# Tasks: 升级玩法通用化

## Preconditions

- [x] Plan 已生成并通过 HITL（`.add/plans/2026-12/10/add-flash-升级玩法通用化-plan-v1.md`）
- [x] Spec 已生成（`spec.md`，S1–S6）
- [x] 基线测试 10/10、`pack:check` OK
- [ ] 真机在线（仅 R 类验证需要；T/E 类离线可跑）

## Forbidden

- 禁止引入运行时依赖（`dependencies` 必须保持为空）
- 禁止改写写分区原语（`PartitionIO.write` / `FastbootIO.flash`）的行为
- 禁止实现 `vendor_boot` 修补（`major` 只允许退出 4）
- 禁止把 `--target` 加回 `gate`（闸门只认会话钉）
- 禁止在测试里连接真机或起子进程
- 禁止提交含本机绝对路径 / 序列号的文件

---

## 第1轮：槽位参数化

- [x] Task 1.1: `lk-watch.sh` 接受槽位参数 — 验证: `bash -n` 通过 + 桩自测 9/9（`tests/lk-watch.selftest.sh`）
  - [x] `T="${1:-a}"`，`IMG="${2:-/data/local/tmp/lk_source.img}"`
  - [x] HEAD / 日志文件名带 `$T`（`lk_head_<slot>.bin`、`lk-watch_<slot>.log`）
  - [x] 只写 `lk_$T`；`T` 与源槽相同时拒绝启动
  - [x] 进程已在跑（PID 存活）时跳过

- [x] Task 1.2: `ota-prepare` 接 `--target` 并写会话钉，`gate` 改为只读钉 — 验证: `--help` 含 `--target`；`gate --target b` 无设备时退出 2
  - [x] `src/cli.mjs`：`ota-prepare` 接受 `--target`（默认 `other`）；`gate` 传 `--target` 时退出 2（设备发现前判定）
  - [x] `src/app.mjs`：`resolveTarget(active, arg)` 纯函数；`cmdOtaPrepare(ctx, target)`
  - [x] `writePin` / `readPin`（`/data/adb/add-flash/session.json`，0600）
  - [x] `cmdGate(ctx)` 改读钉：钉缺失、活动槽变化、源 LK 摘要变化 → 退出 3
  - [x] 去掉 `cmdGate` 对 `lk_a/init_boot_a` 的硬编码

- [x] Task 1.3: 纯逻辑用例 — 验证: `node --test tests/target.test.mjs` 全绿
  - [x] `resolveTarget`：active=a｜other→b；显式 b→b；显式 a→错误
  - [x] `parsePin` / `readPin`：合法 / 缺失 / 损坏 JSON
  - [x] 窗口判定：活动槽 ≠ pin.source → NO-GO

---

## 第2轮：LK 自取件

- [x] Task 2.1: `extract` 取件原语 — 验证: 单测覆盖"已存在且一致 → SKIP"
  - [x] `src/partitions.mjs`：`extract(slot, dest)`，`dd` + 读回 `sha256`
  - [x] 非块设备 → 失败，不创建普通文件
  - [x] 产物摘要 ≠ 源摘要 → 失败并返回原因（`extractVerdict` 纯判据）

- [x] Task 2.2: `judgeLk` 关系判定 — 验证: `node --test tests/policy.test.mjs`
  - [x] `src/policy.mjs`：`judgeLk(part, digest, ctx)`，三分支
  - [x] `locked≠0` → STOP；源槽 → ALLOW；等于源摘要 → ALLOW
  - [x] 已知原厂 → STOP；未知且≠源 → WARN；读不到 → STOP
  - [x] 已知哈希只影响 label，不改变 ALLOW（原厂除外）

- [x] Task 2.3: 接线 — 验证: `--lk-source` 非法值退出 2；`ota-prepare` 不再 push kit LK
  - [x] `src/app.mjs`：默认 `--lk-source active`；`cmdLk` 支持 `active`（设备内 `copy`）
  - [x] `src/cli.mjs`：`--lk-source` 解析与取值校验
  - [x] `src/algorithms.mjs`：`sameAsSource()` 投影
  - [x] 修复 `REPO` 在 npm 布局下指到包外的问题（改用包根 `ROOT`）

- [x] Task 2.4: 用例扩展 — 验证: `node --test` 22/22
  - [x] 关系判定 4 例（源/一致/原厂/未知/回锁）
  - [x] 取件幂等 2 例（一致→SKIP、不一致→失败）
  - [x] 无 kit（空 known）仍可 ALLOW

---

## 第3轮：边界、契约与文档

- [x] Task 3.1: `doctor` 动词 — 验证: `cmdDoctor({adb:'definitely-not-adb'})` 输出动词×依赖表并退出 2
  - [x] 只读、不需 root、不写设备
  - [x] 缺 kit 时列出仍可用动词
  - [x] 缺项退出 2，齐全退出 0

- [x] Task 3.2: `--kind major` → 退出 4 — 验证: 无设备时 `upgrade --kind major` 退出 4
  - [x] `src/cli.mjs` 在设备发现前短路
  - [x] 捕获 `UnsupportedPlan` 输出"缺 vendor_boot 方案"
  - [x] `--kind` 非法值退出 2

- [x] Task 3.3: 文档收敛 — 验证: 三处退出码表一致
  - [x] `docs/HANDBOOK-系统升级.md` 顶部"历史文档"横幅
  - [x] `README.md` 命令表补 `doctor`，退出码补 4
  - [x] `CONTRIBUTING.md` 退出码补 4

- [x] Task 3.4: 发布前检查 — 验证: `pack:check` OK、`node --test` 22/22
  - [x] `scripts/pack-check.mjs` 断言无 `*.img/*.apk/*.so`
  - [x] `package.json` 升 `0.5.0`
  - [ ] 重建 tarball 并记录 sha256（发布时执行，用户已说明发包不急）

---

## Plan→Task 映射

| Plan 决策 | Task |
|---|---|
| 目标槽参数化 + 会话钉 | 1.2、1.3 |
| 自取件 | 2.1、2.3 |
| 关系判定 | 2.2、2.4 |
| 守护参数化 | 1.1 |
| doctor 与依赖矩阵 | 3.1 |
| 退出码 4 与文档 | 3.2、3.3、3.4 |

---

## IDE JSON

```json
[
  { "id": "1.1", "content": "lk-watch.sh 接受槽位参数", "status": "completed" },
  { "id": "1.2", "content": "ota-prepare 接 --target 与写会话钉；gate 只读钉", "status": "completed" },
  { "id": "1.3", "content": "resolveTarget/readPin/窗口判定 纯逻辑用例", "status": "completed" },
  { "id": "2.1", "content": "extract 取件原语 + 读回校验", "status": "completed" },
  { "id": "2.2", "content": "judgeLk 关系判定三分支", "status": "completed" },
  { "id": "2.3", "content": "ota-prepare 默认自取件；lk 支持 active", "status": "completed" },
  { "id": "2.4", "content": "关系判定与取件幂等用例（22/22）", "status": "completed" },
  { "id": "3.1", "content": "doctor 动词与依赖矩阵", "status": "completed" },
  { "id": "3.2", "content": "--kind major 短路退出 4", "status": "completed" },
  { "id": "3.3", "content": "文档收敛（HANDBOOK/README/CONTRIBUTING）", "status": "completed" },
  { "id": "3.4", "content": "pack-check 加强 + 版本 0.5.0（tarball 留到发布）", "status": "completed" }
]
```
