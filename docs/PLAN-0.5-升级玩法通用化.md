# add-flash 0.5 计划 · 小版本升级玩法通用化

日期：2026-12-10
状态：**计划（未实施）**
依据：`RECORD-19.11-to-29.10-升级实录.md` 的一次性流程 + `PRINCIPLE` / `WORKFLOW` 的模型 + 本轮复盘的四个待补
范式：与 [add-coder](https://github.com/xiaomingming92/add-coder) 同源（七维 + 分层 + 只做一件事；`add-` 前缀只加在交付物上）

---

## 0. 定位与边界

**一句话**：把 29.10 那次"凑齐条件才能跑"的脚本，改成**开箱即可跑下一次同 OS 大版本升级**的流水线——
槽位不写死、LK 从当前槽自取、包不依赖本地 kit、文档不留死路。

四个待补 → 四层落点（不新增入口、不新增运行时依赖、不新增二进制）：

| # | 待补 | 现状证据 | 落点 | 风险 |
|---|---|---|---|---|
| **P1** | 槽位写死 | `scripts/lk-watch.sh` 只盯 `lk_a`；`src/app.mjs` 的 `cmdGate` 只判 `lk_a/init_boot_a` | 交互 + 控制（`--target` 贯穿） | 低（只改选路，不改写原语） |
| **P2** | LK 依赖内置 kit 镜像 | `cmdOtaPrepare` push `kit/02-custom/lk_xingc_748a4e10.img` | 数据模型 + 策略（关系判定）+ 原语（取件） | 中（INV-1 的表达变了） |
| **P3** | npm 包与 kit 边界不清 | 包里只有 `scripts/`，装完 `ota-prepare` 全判「未知」→ NO-GO | 交互（`doctor`）+ 文档矩阵 | 低（只读） |
| **P4** | 文档陈旧 / 退出码 4 未接线 | `HANDBOOK` 流程 A 第 5 步已被评估判定不闭环；`strategy.mjs` 的 `UnsupportedPlan` 没有 CLI 出口 | 文档 + 策略接线 | 低 |

**不做**（YAGNI，与 0.4 的边界一致）：

- 不实现跨 OS 大版本的 `vendor_boot` 修补 —— 只做"明确拒绝 + 退出 4"，不假装支持；
- 不做 OTA 下载 / 安装 / 切槽 / 清数据；不改 `misc`；
- 不合并 `pd2509-ota-guard.ps1` / `09-dm-guard`（不同域，合并只会让依赖变脏）；
- 不做多机型 profile、不做 GUI/Web、不引第三方依赖。

### 0.1 与 add 范式对齐

| 范式要求 | 本计划的落法 |
|---|---|
| 七维必须逐条回答 | §1–§7 一节一维，缺一维即视为计划未完成 |
| 判断与动手分开 | 新增 `planOtaPrepare`（纯）与 `cmdOtaPrepare`（执行）两段；策略只输出决定 |
| 纯度规则 | 判据/迁移/投影不碰 `subprocess`、不读文件/时钟；I/O 只在 `util` / `device` / `partitions` |
| 退出码即契约 | 补上 `4`，并写进 `--help`、README、CONTRIBUTING |
| 每步可回退 | 四个 PR 独立，任一 revert 不影响其余；`lk-watch.sh` 新参数对旧调用保持兼容 |
| 只做一件事 | `ota-prepare` 只负责"取件 + 守护 + 快照"，不负责装包、不负责 root |

---

## 1. 业务模型

### 1.1 术语（在 0.4 上新增两个）

| 术语 | 定义 |
|---|---|
| **源槽 source** | 当前活动槽，正在跑的系统；**唯一合法的 LK 来源** |
| **目标槽 target** | OTA 写入、即将切换过去的槽；所有写操作的对象 |
| **自取件** | `dd if=/dev/block/by-name/lk_<source>` 出一份 LK，作为"要搬的根" |
| 搬根 | 把自取件写进 `lk_<target>` |
| 守护 | 200ms 轮询 `lk_<target>`，发现被 OTA 改写就写回 |
| 闸门 | 重启前判定：target 的 LK == 源 LK、init_boot 就绪、misc 有快照 |

### 1.2 不变量：改 1 条、加 3 条

| 编号 | 不变量 | 变化 | 违反后果 |
|---|---|---|---|
| **INV-1** | 重启前，已解锁设备的每个槽 `lk` 必须**等于源槽 LK** | **放宽**（原：必须是已知补丁哈希） | 变砖（INC-001） |
| INV-6 | `target ≠ active` | 保持 | 写正在跑的槽 |
| **INV-7** | 自取件的读回摘要 == 源分区摘要 | 新增 | 拿残件当根 |
| **INV-8** | 守护只写 target；任何命令都不写源槽 LK | 新增 | 把自己脚下的根换掉 |
| **INV-9** | 闸门只判 target + misc，不判"另一个槽" | 新增 | 看错槽放行 |

为什么 INV-1 要放宽：已知哈希是"我这台机、这条线"的证据，换机、换线、换补丁版本就全变「未知」，
工具会一律 WARN/STOP —— 安全但不可用，也让 npm 包退化成"必须带 kit 才能工作"。

放宽后判据变成**关系**：

```
已解锁（flash.locked=0）
  ∧ 源槽此刻在跑（adb 在线即成立）
  ∧ target.lk == source.lk
```

这三条同时成立，"能启动的那份根"就被搬过去了。已知哈希降级为**额外的 PASS 说明**，不再是前置条件。

### 1.3 生命周期

```
idle ──OTA 写入 target──▶ ota_done ──取件+守护──▶ armed
                                                   │ 预置 init_boot（可选）
                                                   ▼
                                              prepared ──重启──▶ switched ──▶ done
                                                                  │验证失败
                                                                  ▼
                                                              rollback（官方降级重刷）
```

0.5 只负责 `armed / prepared`；`switched / done` 仍由 `ota-finish` + 人判定。

**硬约束（不改）**：虚拟 A/B 合并后旧槽逻辑分区会被删除，升级事实上单向；
"垫背"只在重启前成立，退路只有官方降级重刷（清数据）。

### 1.4 成立条件

| 阶段 | 成立条件（不满足不得进入） |
|---|---|
| 自取件 | adb 在线、root 可用、源槽 `lk` 可读、`flash.locked=0` |
| `armed` | 自取件读回一致、`target ≠ source`、守护进程在、misc 快照存在 |
| `prepared` | target `lk` == 源摘要；target `init_boot` 已替换，或显式声明"重启后补" |
| 重启 | `gate --target <t>` 三项全 PASS |

---

## 2. 交互模型

### 2.1 动词变化

| 动词 | 0.4 | 0.5 | 说明 |
|---|---|---|---|
| `status` | ✓ | ✓ | 不变 |
| `verify` | ✓ | ✓ | 不变（两槽都判） |
| `gate` | 写死 `a` | `--target other\|a\|b` | 默认 `other` |
| `flash` / `restore` | ✓ | ✓ | 不变 |
| `upgrade` | ✓ | 增加 `--kind minor\|minor+lk\|major` | `major` → 退出 4 |
| `lk` | ✓ | 增加 `--lk-source active\|file` | 默认 `file`（保持兼容） |
| `ota-prepare` | 写死 `lk_a` + kit 镜像 | `--target` + `--lk-source active` | **默认自取件** |
| `ota-finish` | ✓ | ✓ | 已带 `--target`，不改 |
| `perf` | ✓ | ✓ | 不变 |
| **`doctor`** | — | **新增**（只读） | 环境 / kit / 已知哈希库 / 每个动词的前置自检 |

`doctor` 不写设备、不需要 root；缺什么就说什么，并给出"哪些动词仍可用"。

### 2.2 退出码（补 4）

| 码 | 语义 | 0.5 |
|---|---|---|
| 0 | 成功 | 不变 |
| 1 | 动作失败（设备/刷写/校验） | 不变 |
| 2 | 用法或前置条件不满足 | 不变 |
| 3 | 判定为危险（拒绝执行） | 不变 |
| **4** | **未实现**（跨大版本需修 `vendor_boot`） | 接线：`--kind major` → 抛 `UnsupportedPlan` → 4 |

### 2.3 视图

- `DoctorView`：node / adb / fastboot / `ADDFLASH_KIT` / 已知哈希库 / 设备状态 / **动词 × 依赖矩阵**。
- `PlanView`：源槽、target、源摘要、取件路径、将写哪个分区、预期后果。
- `GateView`：表头固定为 `分区 / 当前值 / 结论 / 要求`，只列 target 与 misc。

### 2.4 页面状态（新增两态）

```
有设备无 root   → doctor / status 允许；ota-prepare 提示"授予 root"
root 可用       → ota-prepare 进入 PlanView（显示源摘要与 target）
守护在跑        → ota-prepare 再次执行只报告"已在跑"，不重启守护（避免 200ms 空窗）
```

---

## 3. 数据模型

### 3.1 新增对象

```js
// 源可以是设备上的活动槽，也可以是本地文件
LkSource = { kind: "active" | "file", slot?: "a"|"b", path?: string, digest: string }

UpgradeSession = { phase, sourceSlot, targetSlot, kind, lkSource }
```

`Policy` 增加显式上下文，**不缓存证据**：

```js
judgeLk(part, digest, { sourceDigest, unlocked, isSourcePart })
```

### 3.2 判定输入显式化

| 事实 | 谁取 | 传给策略 |
|---|---|---|
| 活动槽 | `Device.activeSlot()` | `sourceSlot` |
| 源槽 LK 摘要 | `PartitionIO.sha256("lk_<source>")` | `sourceDigest` |
| 是否解锁 | `getprop ro.boot.flash.locked` | `unlocked` |
| target LK 摘要 | 同上 | `digest` |

策略只回答"该不该、用哪条"，不读文件、不读时钟、不持实例（§6.3 的禁止项沿用）。

---

## 4. 数据流

以"29.10 已跑通、下一次 OTA 写 `_b`"为例：

```
意图: 把根搬到 _b，并把 root 预置进去
  │
  ├─ Fact:    active=a  build=29.10  locked=0
  │           lk_a=748a4e10…(补丁)   lk_b=9f1c…(OTA 刚写入的目标版本原厂)
  │           is_block(lk_b)=true     misc 快照在
  ├─ Verdict: lk_a → ALLOW（源，运行态采信）
  │           lk_b → WARN（未知且 ≠ 源 ⇒ 需 --force，文案提示"可能就是目标版本原厂 LK"）
  ├─ Plan:    LkPlusInitBootPlan(target=b, source=active)
  │             step1 extract lk_a → /data/local/tmp/lk_source.img（读回校验）
  │             step2 write  lk_source → lk_b（读回校验）
  │             step3 recheck lk_b == lk_a
  ├─ Action:  dd + 守护（安装期持续）
  └─ Projection: GateView + 退出码 0/3
```

五层不变：`Fact → Verdict → Plan → Action → Projection`；只有 Action 有副作用。

---

## 5. 控制函数

| 类别 | 新增/改动 | 纯度 |
|---|---|---|
| 纯判据 | `resolveTarget(active, arg)`、`sourceOf(flags, ctx)`、`judgeLk(...)`、`exitCodeFor(kind, decisions)` | 纯 |
| 迁移 | `toArmed(session)`、`toPrepared(session)` | 纯（不落盘） |
| 命令 | `extractLk(port, slot)`、`armWatcher(port, slot, img)`、`disarmWatcher(port)` | 不纯 |
| 投影 | `renderDoctor(env)`、`renderGate(facts, verdicts, target)` | 纯 |
| I/O 端口 | `AdbPort` / `FsPort`（沿用 `device.mjs` / `partitions.mjs`） | 可替身 |

`app.mjs` 的 `cmdOtaPrepare` 拆成两段：

```js
export const planOtaPrepare = (ctx, target) => ({ target, lkSource, steps, gates }); // 纯
export const cmdOtaPrepare = (ctx, target) => { /* 打印 PlanView → 执行 steps */ };
```

这样"无设备也能测一半"的承诺继续成立。

---

## 6. 策略裁决

### 6.1 政策表（新增行以 ★ 标注）

| 对象 | 判定 | 决策 | 呈现 |
|---|---|---|---|
| ★ target `lk` == 源摘要 | 搬根的判据（与已知哈希互证） | **ALLOW** | 绿 + "可启动的那份根已就位" |
| ★ 源 `lk` == `known.lk_stock` | 解锁态 + 原厂 LK | **STOP** | "不要搬，源本身就是坏状态" |
| ★ `flash.locked != 0` | 已回锁 | **STOP** | "先重新解锁，再谈升级" |
| `lk` == `lk_xingc`（已知） | 已知补丁版 | **ALLOW** | 绿 + 标注"已知哈希" |
| `lk` == `lk_stock`（已知） | 原厂 LK | **STOP** | INC-001 |
| `lk` 未知且 **≠** 源 | 可能是目标版本原厂 LK | **WARN** | 需 `--force`，文案写明风险 |
| `init_boot` 任意 | 只影响 root | **ALLOW** | 提示"将覆盖原厂" |
| ★ `--kind major` | 跨 OS 大版本 | **退出 4** | 说明缺 `vendor_boot` 方案 |

### 6.2 选择策略

```js
active === target           → FastbootdChannel     // 仍拒绝（INV-6）
active !== target           → RootDDChannel        // 对槽只能 root+dd
kind === "minor"            → InitBootPlan
kind === "minor+lk"         → LkPlusInitBootPlan   // 0.5 默认路径
kind === "major"            → UnsupportedPlan      // 退出 4
lkSource === "active"       → selfExtract          // 0.5 默认
lkSource === "file"         → 用户给的镜像
```

### 6.3 禁止项（沿用 0.4）

策略不得持有 `Device`、不得缓存哈希、不得执行过程、不得读文件/环境变量 —— 输入必须显式传入。

---

## 7. 关键算法

### 7.1 自取件（幂等）

```
目标文件存在 且 其摘要 == 源分区摘要  → SKIP
否则 dd(源槽) → 读回 → 与源分区摘要比对（INV-7）→ 不一致立即失败
```

- 只读源槽，不写；先 `dd` 到临时文件，读回校验通过后再让守护指向它（避免守护读到半截）。
- 成本：16 MiB 读 ≈ 1–3 s。

### 7.2 守护参数化

```
lk-watch.sh <slot> [img]
  IMG 默认 /data/local/tmp/lk_source.img（自取件产物）
  HEAD=/data/local/tmp/lk_<slot>_head.bin   （首次从 IMG 生成）
  cmp -n 8192 → 不一致才全量 dd → sha256sum 读回 → 写日志
  日志: /data/adb/lk-watch_<slot>.log
```

- 只写 `lk_<slot>`；`slot` 必须是 target（INV-8）。
- 进程已在跑（`pgrep -f "lk-watch.sh <slot>"`）→ 跳过重启，避免 `pkill`+`nohup` 之间的空窗。
- 轮询 200 ms × 8 KiB ≈ 40 KiB/s，对 OTA 的 I/O 影响可忽略。

### 7.3 闸门（target 化）

```
① lk_<target> == 源摘要            （INV-1 + INV-9）
② init_boot_<target> 已不是原厂     （给了 --expect-init-boot 则精确比对）
③ /sdcard/misc_before_ota.img 存在
```

三项全 PASS → `[GO]`；否则 `[NO-GO]` + 每条 FAIL 的具体修复命令。

### 7.4 成本模型（用于文案与超时）

| 动作 | 数据量 | 时间 | 失败代价 |
|---|---|---|---|
| 取件 | 16 MiB | 1–3 s | 可重做，低 |
| 写 `lk` | 16 MiB | <2 s | **高**（启动链废） |
| 写 `init_boot` | 8 MiB | <1 s | 可重写，低 |
| 守护 | ~40 KiB/s | 全程 | 低（发现即回写） |

---

## 8. 落地顺序（四个 PR，逐个可回退）

### P1 · 槽位参数化（先做，风险最低、但决定"下一次"能不能跑）

| 文件 | 改动 |
|---|---|
| `scripts/lk-watch.sh` | `T="${1:-a}"`；HEAD/日志/写入全部按 `lk_$T`；保留无参 = `a` 的兼容 |
| `src/app.mjs` | `prepareTarget()` 复用到 `cmdGate` / `cmdOtaPrepare`；`cmdGate(ctx, target, expect)` |
| `src/cli.mjs` | `gate` / `ota-prepare` 接受 `--target`，默认 `other` |
| `tests/` | `resolveTarget` 纯函数用例；gate 投影用假 facts |

验收：`node bin/add-flash.mjs gate --target b` 在 29.10 上只读输出正确的槽位与结论（gate 本身只读，没有 `--dry-run`）。

### P2 · LK 自取件（去掉对 kit 镜像的硬依赖）

| 文件 | 改动 |
|---|---|
| `src/partitions.mjs` | `extract(slot, dest)`：`dd` + 读回摘要 |
| `src/policy.mjs` | `judgeLk(part, digest, ctx)` 关系判定；`classify` 保留为"额外标签" |
| `src/app.mjs` | `cmdOtaPrepare` 默认 `--lk-source active`；`cmdLk` 支持 `active` |
| `src/algorithms.mjs` | `ensurePartition` 复用；新增 `sameAsSource()` 投影 |

验收：临时把 `ADDFLASH_KIT` 指向空目录，`ota-prepare --lk-source active --dry-run` 仍能给出 ALLOW/STOP 判定。

### P3 · 包边界（doctor + 依赖矩阵）

| 文件 | 改动 |
|---|---|
| `src/cli.mjs` / `src/app.mjs` | 新增 `doctor` 动词（只读，退出 0/2） |
| `README.md` | 新增"动词 × 依赖"表：哪些零 kit、哪些要 `--image` / `ADDFLASH_KIT` |
| `scripts/pack-check.mjs` | 增加"发布包不得含 `*.img/*.apk/*.so`"断言（与 CI 对齐） |

验收：`node bin/add-flash.mjs doctor`（或装包后 `add-flash doctor`）能明确说"缺 kit，以下动词仍可用：status / verify / ota-prepare（自取件）…"。

### P4 · 文档收敛 + 退出码 4

| 文件 | 改动 |
|---|---|
| `docs/HANDBOOK-系统升级.md` | 顶部加"历史文档"横幅：流程 A 第 5 步不闭环，现行流程见 `WORKFLOW` + 本计划 |
| `src/cli.mjs` | `--kind` 在设备发现与镜像校验**之前**短路（`major` 无需真机即可返回 4）；`catch UnsupportedPlan` → 4；`--help` 补 4 与新 flags |
| `README.md` / `CONTRIBUTING.md` | 退出码表补 4；命令表补 `doctor` |
| `docs/RECORD-19.11-to-29.10-升级实录.md` | 末尾加"0.5 通用化后应如何跑"的指针（不伪造实测数据） |

验收：`node bin/add-flash.mjs upgrade --kind major` 在**无设备**时也输出"缺 vendor_boot 方案"并退出 4；三处文档对同一事实的表述一致。

---

## 9. 回归用例（在现有 10 条上新增 6 条）

| # | 用例 | 覆盖维度 | 期望 |
|---|---|---|---|
| 11 | 活动 `a`，`gate --target b` | 交互 + 不变量 INV-9 | 只判 `lk_b/init_boot_b`，退出 0/3 |
| 12 | `--target active` | INV-6 | 退出 2，不写 |
| 13 | 自取件读回 ≠ 源摘要 | INV-7 | 退出 1，不起守护 |
| 14 | target `lk` 未知且 ≠ 源 | 策略 | WARN；无 `--force` 不继续 |
| 15 | `--kind major`（无设备） | 策略 + 交互 | 退出 4，文案说明缺 `vendor_boot` |
| 16 | 无 kit 但 `--lk-source active` | 数据模型 + 包边界 | 判定可用，doctor 报 kit 缺失但不阻塞 |

现有 1–10 必须保持全绿（`npm test` 10/10 → 16/16）。

---

## 10. 完成定义（DoD）

- [ ] `npm test` 16/16；`pack:check` OK；仓库无二进制、无本地路径/序列号（CI 两项扫描保持绿）
- [ ] 真机只读验证：29.10 上 `doctor`、`status`、`gate --target b` 输出正确
- [ ] 真机写入验证：下一次小版本升级按 `ota-prepare --target other` → 装包 → `gate --target` 全绿
  （**必须留下日志与哈希**，否则只算"代码完成"，不算"玩法通用化完成"）
- [ ] 文档三处一致：README 命令表、`--help`、退出码表；HANDBOOK 已标历史
- [ ] 版本 `0.5.0`，tarball 重建并记录 sha256 / integrity

---

## 11. 风险与回滚

| 风险 | 缓解 | 回滚 |
|---|---|---|
| P1 改错槽 → 写活动槽 | `prepareTarget` 前置拒绝；`gate` 只读；写入仍走 `ensurePartition` 的读回校验 | revert P1，恢复写死 `a` |
| P2 关系判定放宽过头 | INV-1 仍要求 `locked=0`；源槽原厂 LK 直接 STOP；未知一律 WARN | revert P2，`ota-prepare` 回到 kit 镜像 + 已知哈希判定 |
| 守护与 OTA 抢写 | 200 ms 轮询 + 首 8 KiB 快检；只在安装窗口运行 | 停守护，用 `gate` 在重启前判断 |
| 文档又出现死路 | P4 的横幅 + 每篇顶部标"适用版本/日期" | 文档 revert 不影响代码 |

---

## 12. 发布

0.5.0 沿用 `CONTRIBUTING.md` §9：`pack-tarball` → `pack-check` → `npm publish ./dist/...` → 回读 integrity。
scope 仍是 `@add-coder`；发布前确认 `npm org ls add-coder`。
