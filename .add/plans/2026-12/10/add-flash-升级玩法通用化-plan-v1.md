# add-flash-升级玩法通用化-plan-v1

> **Plan/Spec 边界提醒**：Plan 回答"改什么、为什么改、改哪里"——写到让 Review 能判断方向对不对、有没有遗漏维度的程度（文件路径 + Task 验收标准 + 架构维度全覆盖）。**不要**在 Plan 中写完整 TS 类型定义、WHEN-THEN 场景、精确函数签名——那是 Spec 的职责。

## PLAN 元信息

- **Plan 名称**: add-flash-upgrade-generalization-1
- **启动时间**: 2026-12-10T09:23:40+08:00
- **主导 AI**: DSH · deepseek-flash（root agent `lead`）
- **执行风格**: `stepwise`（逐轮逐 Task 停下等确认）
- **关联文档**:
  - ADD Route: 不适用（本 Plan 由用户指令直接发起："立 add 风格的 plan，处理 4 个待补"）
  - Handoff: `.add/plans/2026-12/10/add-flash-升级玩法通用化-handoff-v1.md`（待生成）
  - Review: `.add/reviews/add-flash-review-v1.md`（待生成）
  - 现行规范: `docs/PLAN-0.5-升级玩法通用化.md`（指针，正文已迁至本文件）
- **ADD-7 审计策略**:

| 文件 | targetType | action | beforeState | afterState | 状态 |
|-----|-----------|--------|------------|-----------|------|
| `scripts/lk-watch.sh` | SCRIPT | COMPONENT_MODIFIED | 写死 `lk_a`、日志单槽 | 接受 `<slot>` 参数，无参回退 `a` | 待实施 |
| `src/app.mjs` | COMPONENT | COMPONENT_MODIFIED | `cmdGate` 写死 `a`；`cmdOtaPrepare` push kit 镜像 | `gate/ota-prepare` 走统一 target；默认自取件 | 待实施 |
| `src/cli.mjs` | COMPONENT | COMPONENT_MODIFIED | 无 `--target`(gate/ota-prepare)、无 `--kind`、无 `doctor` | 补齐三个入口，`major` 短路返回 4 | 待实施 |
| `src/policy.mjs` | COMPONENT | COMPONENT_MODIFIED | `judge(part,digest)` 只认已知哈希 | 新增关系判定 `judgeLk(part,digest,ctx)` | 待实施 |
| `src/partitions.mjs` | COMPONENT | COMPONENT_MODIFIED | 只有 `write` 原语 | 新增 `extract(slot,dest)` 取件原语 | 待实施 |
| `src/algorithms.mjs` | COMPONENT | COMPONENT_MODIFIED | `ensurePartition` 写后校验 | 新增 `sameAsSource` 投影（只读判据） | 待实施 |
| `tests/policy.test.mjs` | TEST | COMPONENT_MODIFIED | 5 条纯逻辑用例 | 增加关系判定 4 例 | 待实施 |
| `tests/algorithms.test.mjs` | TEST | COMPONENT_MODIFIED | 写后校验/退出码用例 | 增加 target/幂等/取件 2 例 | 待实施 |
| `README.md` / `CONTRIBUTING.md` / `docs/HANDBOOK-系统升级.md` | DOC | COMPONENT_MODIFIED | 命令表与退出码缺 4；HANDBOOK 流程 A 未标历史 | 三处口径一致，HANDBOOK 标历史 | 待实施 |
| `package.json` | CONFIG | COMPONENT_MODIFIED | `0.4.0`，devDeps 已含 add-coder | `0.5.0`；不新增运行时依赖 | 待实施 |

---

## HITL 计划总览（一次性提交人类审核）

> **规则**：AI 先在此表中列出 Plan 的全部关键决策，等待人类一次性拍板后再展开详细设计。
> 禁止跳过此表直接写正文——这是方向校准入口。

| 维度 | 内容 | 人类决策 |
|------|------|:---:|
| 影响模块 | `cli`（入口/动词）· `app`（编排）· `policy`（判定）· `partitions`（I/O 原语）· `scripts/lk-watch.sh`（设备端守护）· 文档 · 测试 | 待拍板 |
| 预估文件数 | 10 个文件（8 修改 / 2 新建：`tests/target.test.mjs`、`tests/doctor.test.mjs`） | 待拍板 |
| 架构变更 | 无新层。在现有 `cli → app → strategy/policy/algorithms → device/partitions → util` 内：新增 `doctor` 动词、`judgeLk` 关系判定、`extract` 取件原语、`SessionPin` 会话钉（设备端 `session.json`）；**不改写原语通道** | 待拍板 |
| 新增依赖 | 无（仍为零运行时依赖；`add-coder` 是 devDependency，不进 `dependencies`） | 待拍板 |
| 风险等级 | 🟡 中（P2 把 INV-1 从"已知哈希"放宽为"等于源槽 LK"，是判据变更，不是写路径变更） | 待拍板 |
| 预计轮次 | 3 轮（P1 → P2 → P3/P4） | 待拍板 |

> **人类确认后**：AI 在下方展开完整 Plan 设计，并在 Step 1 生成对应 Spec。

---

## Review 回流记录

> **功能**：总览索引——记录所有 review 发现及其回流落点。首版无 Review  inflow。

| # | 来源阶段 | 严重度 | 发现 | 回流落点 |
|---|:---:|:---:|------|------|
| — | — | — | 本版为首版，尚无 Review 回流 | — |

---

## 一、背景与目标

### 1.1 问题现状

19.11 → 29.10 的实战跑通了"升级保 root"，但产物是**一次性脚本**，不是可重复的流水线。复盘出四个待补（证据见 `docs/RECORD-19.11-to-29.10-升级实录.md`、`docs/WORKFLOW-解锁机的定制升级.md`）：

1. **槽位写死**：`scripts/lk-watch.sh` 只盯 `lk_a`，`src/app.mjs` 的 `cmdGate` 只判 `lk_a/init_boot_a`，`cmdOtaPrepare` push 固定 kit 镜像。29.10 之后活动槽是 `_a`，下一次 OTA 目标会是 `_b` —— 守护与闸门都会看错槽。
2. **LK 依赖内置镜像**：搬根依赖 `kit/02-custom/lk_xingc_748a4e10.img`；换机/换线/换补丁版本后判据全变"未知"，npm 包脱离 kit 就跑不了 `ota-prepare`。
3. **包与 kit 边界不清**：安装包不含 `kit/`，`ADDFLASH_KIT` 缺失时工具只能一律 NO-GO，用户不知道"哪些动词仍可用"。
4. **文档陈旧**：`docs/HANDBOOK-系统升级.md` 流程 A 第 5 步"刷完起不来再补刷"已被评估判定不闭环；`strategy.mjs` 的 `UnsupportedPlan` 没有 CLI 出口，退出码 `4` 只存在于文档。

### 1.2 目标

把"凑齐条件才能跑"的脚本，改成**开箱即可跑下一次同 OS 大版本升级**的流水线：

- 目标槽由参数决定，任何动词不再写死 `a`；
- 补丁 LK 从**当前活动槽自取**（它天然是能启动的那份根），并以"target == source"为搬根判据；
- 安装包在无 kit 时仍能完成 `status / verify / ota-prepare / gate` 的核心判定，缺什么由 `doctor` 说清；
- 文档与退出码契约三处一致，跨大版本**明确拒绝**（退出 4），不静默降级。

**非目标（YAGNI）**：不实现跨大版本 `vendor_boot` 修补；不做 OTA 下载/安装/切槽/清数据；不改 `misc`；不合并 `ota-guard` / `09-dm-guard`；不做多机型 profile、GUI、运行时依赖。

---

## 二、方案选型

### 2.1 候选方案对比

| 方案 | 判据来源 | 换机/换线可用 | 依赖 kit | 风险 | 结论 |
|------|---------|:---:|:---:|:---:|------|
| A：继续用已知哈希库（`kit/01-stock`、`02-custom`） | 静态哈希表 | ❌ 全变"未知" | 强 | 低 | 否（不可移植，正是待补 2） |
| B：要求用户先准备目标版本补丁 LK | 版本绑定 | ❌ 新 LK 打补丁 = NEBUMTK GUI 手工 | 中 | 高（30.30 已证"打得上起不来"） | 否（把未知前移，没消除） |
| **C：自取件 + 关系判定**（选它） | `target.lk == source.lk` ∧ `locked=0` | ✅ 任意机型/线 | 无 | 中 | **是**（社区玩法的本质，29.10 实测背书） |
| D：只放宽 `--force` 门槛 | 人工背书 | 部分 | 无 | 高（无判据） | 否（等于没有安全网） |

### 2.2 选型理由

- C 的判据是**关系**而不是**常量**：源槽此刻在跑、已解锁，说明它的 LK 就是能启动的那份；搬过去即可。已知哈希降级为"额外 PASS 说明"，不再是前置条件。
- C 同时解决待补 2 与 3：不再需要 `kit/02-custom/*.img`，npm 包可独立工作。
- C 的风险用三条硬约束兜底：`locked≠0 → STOP`；源 LK == 已知原厂 → STOP；target 未知且 ≠ 源 → WARN（需 `--force`）。
- 不选 B 的实验依据：30.30 的补丁 LK "打得上、起不来"（INC-003），版本绑定不可类推。

---

## 三、架构设计

### 3.1 数据流转（文件级，含回退路径）

```
① 准备（旧系统仍在跑，root 可用）
  src/cli.mjs            parse --target/--lk-source → app.cmdOtaPrepare(ctx, target)
    └─ src/app.mjs       resolveTarget(active, "other")        [纯判据]
         ├─ target == active → 退出 2（INV-6）
         ├─ 写会话钉 /data/adb/add-flash/session.json
         │    {sourceSlot, targetSlot, sourceLkDigest, startedAt}
         └─ 否则进入取件
② 自取件（P2）
  src/partitions.mjs     extract(source, "/data/local/tmp/lk_source.img")
         │  dd 源槽 lk → 读回 sha256
         ├─ 读回 ≠ 源摘要 → 退出 1，不启守护            【回退：无设备写入】
         └─ 一致 → 交给策略
③ 判定（P2）
  src/policy.mjs         judgeLk("lk_<target>", digest, {sourceDigest, unlocked})
         ├─ STOP  → 退出 3，打印"不要重启"               【回退：ota-guard -Mode restore-lk】
         ├─ WARN  → 无 --force 退出 2                    【回退：用户确认后重跑】
         └─ ALLOW → 继续
④ 守护（P1）
  src/app.mjs            push scripts/lk-watch.sh <slot> → su nohup
         │  pgrep 已在跑 → 跳过（避免 200ms 空窗）
         └─ 未跑起来 → 退出 1；gate 仍作最后闸门         【回退：手动 gate 判定后再重启】
⑤ 装包（人/GUI，本工具不参与）
  vivo 本地升级 → 目标槽被写官方 lk/init_boot
         └─ 守护在安装窗口内把 lk_<target> 改回源 LK
⑥ 闸门（P1）
  src/app.mjs            cmdGate(ctx, pinPath, expectInitBoot)
         ├─ 钉缺失 / 当前活动槽 ≠ pin.sourceSlot → NO-GO（3）  ← 窗口已关，别看了
         ├─ 当前 lk_<source> ≠ pin.sourceLkDigest → NO-GO（3）  ← 源根被换过
         ├─ lk_<pin.targetSlot> ≠ 源摘要 → NO-GO（3）
         ├─ init_boot_<pin.targetSlot> 未就绪 → NO-GO（3）
         └─ misc 快照缺失 → NO-GO（3）
⑦ 重启 → 新系统；root 由 ota-finish / 预置 init_boot 负责（不在本 Plan 范围）
```

### 3.2 组件关系

```
src/cli.mjs         动词/参数/退出码（加法：doctor、--target、--kind、--lk-source）
  └─ src/app.mjs    编排：plan*（纯）与 cmd*（执行）分离；prepare 选槽，gate 只读会话钉
       ├─ src/strategy.mjs   选路（major → UnsupportedPlan → 4）
       ├─ src/policy.mjs     判据（已知哈希 + 关系判定，双轨）
       ├─ src/algorithms.mjs 投影（sameAsSource / 表格 / 退出码）
       └─ src/partitions.mjs I/O 原语（extract / write / sha256 / isBlock）
script: scripts/lk-watch.sh  设备端守护（参数化 slot，无参 = a）
```

依赖方向不变：`cli → app → strategy/policy/algorithms → device/partitions → util`。

### 3.3 数据模型变更

| 对象 | 变化 | 说明 |
|---|---|---|
| `LkSource` | 新增（值对象） | `{kind:"active"\|"file", slot?, path?, digest}`；纯数据，不含 I/O |
| `UpgradeSession` | 新增（会话） | `{phase, sourceSlot, targetSlot, kind, lkSource}`；短生命周期，不落盘 |
| `SessionPin` | 新增（设备端落盘） | `/data/adb/add-flash/session.json`：`{sourceSlot, targetSlot, sourceLkDigest, startedAt}`；`gate` 只认钉子，不重新推 `other` |
| `Policy` | 方法扩展 | `judgeLk(part, digest, ctx)`；`ctx` 显式传入，策略不缓存证据 |
| 已知哈希库 | 语义降级 | 从"前置条件"变为"额外标签"；空库不再阻塞核心判定 |

不变量调整（详细条款见 Spec §1）：INV-1 由"每槽 LK = 已知补丁哈希"放宽为"重启前每槽 LK = 源槽 LK"；新增 INV-7（取件读回一致）、INV-8（守护只写 target）、INV-9（闸门只判 target）、INV-10（闸门必须与 prepare 的会话钉同源，活动槽变了即窗口关闭）。

### 3.4 Plan→Spec 实施映射

> 从设计决策到精确实施的一对一映射。每行对应 Spec 中的一节。

| Plan 设计决策 | Spec 实施 | 文件 | 关键变更 |
|------|------|------|------|
| 目标槽参数化，任何动词不写死 `a`；槽位由设备事实推导、会话钉固化 | Spec §1 目标槽解析、会话钉与 CLI 契约 | `src/cli.mjs`、`src/app.mjs` | `ota-prepare` 接 `--target`（默认 `other`）；`resolveTarget` 纯函数；prepare 写钉、`gate` 只读钉（不再接 target） |
| 搬根改为"从源槽自取" | Spec §2 取件原语与幂等 | `src/partitions.mjs`、`src/app.mjs` | `extract(slot,dest)`；已存在且摘要一致则 SKIP |
| 判据从常量改为关系 | Spec §3 LK 关系判定 | `src/policy.mjs` | `judgeLk` 三分支：ALLOW / WARN / STOP；已知哈希仅作标签 |
| 守护支持任意槽 | Spec §4 守护参数化 | `scripts/lk-watch.sh` | `T="${1:-a}"`；HEAD/日志/写入按 `lk_$T`；在跑则跳过 |
| 无 kit 可用 + 自检 | Spec §5 doctor 与依赖矩阵 | `src/cli.mjs`、`src/app.mjs`、`README.md` | 新增 `doctor`（只读，0/2）；动词×依赖表 |
| 跨大版本明确拒绝 | Spec §6 退出码 4 与文档收敛 | `src/cli.mjs`、`src/strategy.mjs`、`docs/HANDBOOK-系统升级.md` | `--kind major` 在设备发现前短路 → 4；HANDBOOK 标历史 |

---

## 四、实施 Task 概要

> **Plan/Tasks 边界**：本文是概要表（Task # + 文件 + 说明 + 验收），供 HITL 审核和架构概览。详细子任务拆解 + 验证证据见 `.add/specs/add-flash-升级玩法通用化/tasks.md`（Step 1 生成）。

```
轮次 1: 槽位参数化（P1，风险最低，先让"下一次"不看错槽）
  ├── Task 1.1: lk-watch.sh 接受 <slot>，无参回退 a（scripts/lk-watch.sh）
  ├── Task 1.2: ota-prepare 接 --target 并写会话钉；gate 改为只读钉（src/cli.mjs、src/app.mjs）
  └── Task 1.3: resolveTarget 纯函数 + 钉过期/活动槽变化用例 + gate 投影假 facts（tests/target.test.mjs）

轮次 2: 自取件（P2，判据从常量改为关系）
  ├── Task 2.1: extract 取件原语 + 读回校验（src/partitions.mjs）
  │     └── 产出 → 被 2.3 消费
  ├── Task 2.2: judgeLk 关系判定 + 三分支（src/policy.mjs）
  │     └── 产出 → 被 2.3 消费
  ├── Task 2.3: ota-prepare 默认 --lk-source active；lk 支持 active（src/app.mjs、src/cli.mjs）
  │     └── 消费 2.1 / 2.2
  └── Task 2.4: 关系判定 4 例 + 取件幂等 2 例（tests/policy.test.mjs、tests/algorithms.test.mjs）

轮次 3: 边界、契约与文档（P3/P4）
  ├── Task 3.1: doctor 动词 + 依赖矩阵（src/cli.mjs、src/app.mjs、README.md）
  ├── Task 3.2: --kind major 短路 → 退出 4（src/cli.mjs）
  ├── Task 3.3: 文档收敛（HANDBOOK 标历史、README/CONTRIBUTING 退出码表、RECORD 指针）
  └── Task 3.4: pack-check 加强 + 全量回归 + 版本 0.5.0（scripts/pack-check.mjs、package.json）
```

依赖：轮次 2 依赖轮次 1 的 target 语义；轮次 3 依赖轮次 2 的判定；每轮可独立回退。

---

## 五、验收标准

- [ ] `npm test` 16/16（现有 10 条全绿 + 新增 6 条），`pack:check` OK
- [ ] 仓库 CI 两条扫描保持绿：无二进制、无敏感信息（序列号 / 本机绝对路径）
- [ ] 真机只读验证：29.10 上 `doctor`、`status`、`gate`（读会话钉）输出正确
- [ ] 窗口判定：prepare 后重启过 / 活动槽已变 / 钉缺失 时 `gate` 一律 NO-GO，不误放行
- [ ] 真机写入验证：下一次小版本升级按 `ota-prepare --target other` → 装包 → `gate`（读钉）全绿（留日志与哈希）
- [ ] `upgrade --kind major` 在无设备时输出"缺 vendor_boot 方案"并退出 4
- [ ] 文档三处一致：README 命令表、`--help`、退出码表；HANDBOOK 已标历史
- [ ] 版本 `0.5.0`，tarball 重建并记录 sha256 / integrity

---

## 六、关联文档

| 文档 | 路径 |
|------|------|
| ADD Route | 不适用（用户指令直接发起） |
| Handoff | `.add/plans/2026-12/10/add-flash-升级玩法通用化-handoff-v1.md`（待生成） |
| Review | `.add/reviews/add-flash-review-v1.md`（待生成） |
| Spec | `.add/specs/add-flash-升级玩法通用化/spec.md`（Step 1） |
| Tasks | `.add/specs/add-flash-升级玩法通用化/tasks.md`（Step 1） |
| Checklist | `.add/specs/add-flash-升级玩法通用化/checklist.md`（Step 1） |
| 证据链 | `docs/RECORD-19.11-to-29.10-升级实录.md`、`docs/WORKFLOW-解锁机的定制升级.md`、`docs/PRINCIPLE-升级保root的底层原理.md` |
