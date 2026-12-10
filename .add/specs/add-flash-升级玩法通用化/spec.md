# 升级玩法通用化 Spec

> 对应 Plan: `.add/plans/2026-12/10/add-flash-升级玩法通用化-plan-v1.md`

> **Spec 的职责**：定义可验收的行为，以及实现这些行为所需的模块代码设计。本文件把 Plan 的六个设计决策落成实现合同；`tasks.md` 编排施工及依赖，`checklist.md` 记录验收结果和证据。
> **填写方式**：先写编号行为章节，再写"模块代码设计"。按业务能力模块组织，不按文件机械拆。
> **真源分工**：公共类型与设计事实各保留一处，其他位置引用；本文件不重复填写 Task 完成状态与测试记录。

> **条款 id 规范**：每条 `- WHEN …` 就是一条条款，id 形如 `S{节号}.{节内出现序}`（序从 1 起，按出现序）。正文不必写 id——解析器按"节序 + 节内出现序"赋 id。tasks 的 `verify` 与 checklist 尾部用 `spec#S{n}.{m}` 引用。

---

## ADD 合同面（端口与四轴）

> 本波触及"控制面"与"数据面"，不触及业务工作流、GUI 与 Agent 执行。未触及项写明理由，不留空。

### 六件套触及面

| 件 | 本波是否触及 | 合同落点 |
|---|---|---|
| 业务模型 | 是 | 升级会话生命周期：`ota_done → armed → prepared`；成立条件见 §1 |
| 交互模型 | 是 | 动词与退出码契约：`ota-prepare --target`、`gate` 只读钉、`doctor`；见 §1、§5、§6 |
| 数据模型 | 是 | `LkSource`、`SessionPin`、`Verdict`；不变量 INV-1/6/7/8/9/10；见 §1–§3 |
| 数据流 | 是 | 事实（设备槽/LK 摘要）→ 判定 → 计划 → 执行 → 投影；见 Plan §3.1 |
| 控制函数 | 是 | 纯判据 `resolveTarget`、`judgeLk`；命令 `extract`、`write`、`armWatcher`；投影 `renderGate` |
| caijuehub | 否 | 本波无规则中心变更；判据以本 Spec 条款为真源，不引入 TOML 政策层 |
| 关键算法 | 是 | 取件幂等、守护快检（首 8 KiB）、闸门三项判定；见 §2、§4 |

### 四轴正交声明

| 轴 | 本波是否改写权威 | 权威 | 本 Spec 允许／禁止 |
|---|---|---|---|
| 领域生命周期 | 否 | 升级会话状态机（本 Spec §1） | 只读设备事实；禁止用 CLI 参数改写生命周期节点 |
| 编制轴（conditions→environment→accounting→document） | 否 | 不适用（本项目无编制工作流） | 不引入 |
| Agent 执行 | 否 | 不适用（工具由人/宿主调用） | Agent 只传意图，不传槽位事实 |
| GUI／Dynamic UE | 否 | 不适用（CLI 工具） | 不引入 View／Session 概念 |

### 必填端口（有则写清，无则「不适用＋理由」）

| 端口 | 本波合同 |
|---|---|
| Grant／授信／写权限 | root（`su -c id` 含 `uid=0`）+ 写操作 `--yes`；无 root 时写类动词退出 2 |
| 证据回流 | 每条判定输出"分区/当前值/结论/要求"四列；写后读回摘要；真机记录进 `checklist.md` |
| `BusinessCommand` 写入口 | 不适用（无业务命令层） |
| `BusinessWorkspaceView` 读投影 | 不适用（无 GUI） |
| `WorkspaceUiSession` | 不适用（无 GUI） |
| `InteractionFeedback` | 不适用（CLI 以退出码 + 文本反馈：0/1/2/3/4） |
| 未知保留 | 分区名错/读不到摘要 → `STOP`（fail-closed）；未知哈希 → `WARN` 且需 `--force`；缺省 `--target` → `other` |

---

## Plan→Spec 映射

> 与 Plan §3.4 表格一一对应。DPS 检测此表判断映射覆盖度。

| # | Plan 决策 | 文件 | 关键变更 |
|---|------|------|------|
| 1 | 目标槽参数化、会话钉固化 | `src/cli.mjs`、`src/app.mjs` | `ota-prepare --target`；`resolveTarget` 纯函数；prepare 写钉、`gate` 只读钉 |
| 2 | 搬根改为"从源槽自取" | `src/partitions.mjs`、`src/app.mjs` | `extract(slot,dest)`；已存在且摘要一致则 SKIP |
| 3 | 判据从常量改为关系 | `src/policy.mjs` | `judgeLk` 三分支：ALLOW / WARN / STOP；已知哈希仅作标签 |
| 4 | 守护支持任意槽 | `scripts/lk-watch.sh` | `T="${1:-a}"`；HEAD/日志/写入按 `lk_$T`；在跑则跳过 |
| 5 | 无 kit 可用 + 自检 | `src/cli.mjs`、`src/app.mjs`、`README.md` | 新增 `doctor`（只读，0/2）；动词×依赖表 |
| 6 | 跨大版本明确拒绝 | `src/cli.mjs`、`src/strategy.mjs`、`docs/HANDBOOK-系统升级.md` | `--kind major` 在设备发现前短路 → 4；HANDBOOK 标历史 |

---

## 1. 目标槽解析与会话钉

> **Plan 决策**:（见映射表第 1 行）
> **文件**: `src/cli.mjs`、`src/app.mjs`

### 类型/接口定义

```typescript
type Slot = "a" | "b";
type TargetArg = "other" | Slot;

interface Target {
  source: Slot;
  target: Slot;
}

interface SessionPin {
  sourceSlot: Slot;
  targetSlot: Slot;
  sourceLkDigest: string;  // sha256(源槽 lk)
  startedAt: string;       // ISO-8601
}

// 纯判据：不读设备、不读时钟
function resolveTarget(active: string, arg: string | undefined): Target | { error: string };
```

### WHEN-THEN

- WHEN `ro.boot.slot_suffix` 为 `_a` 或 `_b` → THEN 活动槽取对应字母；读不到则退出 2
- WHEN `--target` 缺省 → THEN 按 `other` 处理
- WHEN `--target other` → THEN 目标槽取活动槽的另一槽
- WHEN `--target` 显式给出 `a`/`b` 且等于活动槽 → THEN 退出 2，不写设备（INV-6）
- WHEN `--target` 不是 `other`/`a`/`b` → THEN 退出 2，提示可选值
- WHEN `ota-prepare` 解析出目标槽 → THEN 把 `SessionPin` 写入 `/data/adb/add-flash/session.json`（权限 0600），覆盖旧钉
- WHEN 写钉失败 → THEN 退出 1，且不启动守护（没有钉就没有闸门）
- WHEN `gate` 执行 → THEN 只读钉，不重新推导 `other`
- WHEN 钉缺失或 JSON 损坏 → THEN 退出 3，提示"重跑 ota-prepare"
- WHEN 当前活动槽 ≠ `pin.sourceSlot` → THEN 退出 3，提示"窗口已关闭"（INV-10）
- WHEN 当前源槽 LK 摘要 ≠ `pin.sourceLkDigest` → THEN 退出 3，提示"源根已被替换"
- WHEN 给 `gate` 传 `--target` → THEN 退出 2，提示"gate 只认会话钉"

## 2. LK 自取件

> **Plan 决策**:（见映射表第 2 行）
> **文件**: `src/partitions.mjs`、`src/app.mjs`

### 类型/接口定义

```typescript
interface LkSource {
  kind: "active" | "file";
  slot?: Slot;
  path?: string;
  digest: string;
}

// I/O 原语：只读源槽，产物写临时文件
function extract(port: PartitionPort, slot: Slot, dest: string): { ok: boolean; digest?: string; reason?: string };
```

### WHEN-THEN

- WHEN `--lk-source active`（缺省）→ THEN 源取当前活动槽的 `lk_<source>`
- WHEN `--lk-source file` → THEN 源取 `--image` 指定文件，并校验可读与大小
- WHEN 源分区不是块设备 → THEN 退出 1，不创建普通文件冒充（INV-5）
- WHEN 目标临时文件已存在且摘要等于源分区摘要 → THEN SKIP，不重复 `dd`
- WHEN 取件完成 → THEN 读回摘要必须等于源分区摘要，否则退出 1 且不启动守护（INV-7）
- WHEN 取件读回一致 → THEN 把摘要写入 `LkSource.digest` 并参与后续判定
- WHEN 取件过程 → THEN 只读源槽，任何路径都不写源槽 LK（INV-8）

## 3. LK 关系判定

> **Plan 决策**:（见映射表第 3 行）
> **文件**: `src/policy.mjs`

### 类型/接口定义

```typescript
interface JudgeContext {
  sourceDigest: string;
  unlocked: boolean;      // flash.locked === "0"
  isSource: boolean;      // 被判分区是否就是源槽
}

function judgeLk(part: string, digest: string | null, ctx: JudgeContext): Verdict;
```

### WHEN-THEN

- WHEN `flash.locked` ≠ `0` → THEN 决策 `STOP`，理由"设备已回锁"
- WHEN 被判分区是源槽 → THEN 决策 `ALLOW`，标签"运行中（采信）"
- WHEN `digest` 等于 `ctx.sourceDigest` → THEN 决策 `ALLOW`，标签"与源槽一致"
- WHEN `digest` 等于已知原厂 LK 摘要 → THEN 决策 `STOP`（INC-001）
- WHEN `digest` 未知且不等于源摘要 → THEN 决策 `WARN`，文案提示"可能是目标版本原厂 LK"
- WHEN 摘要读不到（`null`）→ THEN 决策 `STOP`，理由"分区名错或无权限"
- WHEN 摘要命中已知补丁哈希 → THEN 仅把标签标为"已知补丁"并附注，不改变决策
- WHEN 判定结果为 `STOP` → THEN 调用方退出 3，且不写设备

## 4. 守护参数化

> **Plan 决策**:（见映射表第 4 行）
> **文件**: `scripts/lk-watch.sh`

### 类型/接口定义

```sh
# 用法：lk-watch.sh [slot] [img]
# slot 缺省 a；img 缺省 /data/local/tmp/lk_source.img
```

### WHEN-THEN

- WHEN 传入 `slot` → THEN 只比对与写回 `lk_<slot>`，HEAD 与日志按槽命名
- WHEN 未传参 → THEN 等价于 `slot=a`，保持旧调用兼容
- WHEN 发现目标槽已被改写成非源摘要 → THEN 全量 `dd` 回源 LK，并写日志"restored"
- WHEN 进程已在运行同一槽 → THEN 不重复拉起，仅报告"已在跑"，避免空窗
- WHEN `sys.boot_completed` ≠ `1` → THEN 退出循环
- WHEN 期望镜像文件缺失 → THEN 立即退出 1，不进入轮询
- WHEN 源槽与目标槽相同 → THEN 拒绝启动（INV-8；守护只写对槽）

## 5. doctor 与依赖矩阵

> **Plan 决策**:（见映射表第 5 行）
> **文件**: `src/cli.mjs`、`src/app.mjs`、`README.md`

### 类型/接口定义

```typescript
interface DoctorReport {
  env: { node: string; adb: boolean; fastboot: boolean; kit: boolean; knownHashes: number };
  device: { state: string; slot?: Slot; locked?: string } | null;
  verbs: Array<{ name: string; needs: string[]; available: boolean }>;
}
```

### WHEN-THEN

- WHEN `doctor` 执行 → THEN 只读：不写设备、不需要 root、不启动守护
- WHEN `ADDFLASH_KIT` 缺失 → THEN 标注"无 kit"，并列出仍可用的动词（`status`/`verify`/`ota-prepare` 自取件/`gate`）
- WHEN 环境齐全 → THEN 退出 0；缺任一必需项 → THEN 退出 2 并逐项说明
- WHEN 输出 → THEN 包含"动词 × 依赖"表，每行标注需要 `--image` 还是 `ADDFLASH_KIT`
- WHEN 设备在线 → THEN 附一行当前槽与 `flash.locked`，不输出序列号

## 6. 退出码 4 与文档收敛

> **Plan 决策**:（见映射表第 6 行）
> **文件**: `src/cli.mjs`、`src/strategy.mjs`、`docs/HANDBOOK-系统升级.md`

### 类型/接口定义

```typescript
type UpgradeKind = "minor" | "minor+lk" | "major";
// major 走 UnsupportedPlan，不进入设备发现
```

### WHEN-THEN

- WHEN `--kind major` → THEN 在设备发现与镜像校验之前短路，输出"缺 vendor_boot 方案"，退出 4
- WHEN `--kind minor` 或缺省 → THEN 保持现有 `upgrade` 行为（只写目标槽 init_boot）
- WHEN `--kind` 取其它值 → THEN 退出 2，列出可选值
- WHEN 打开 `docs/HANDBOOK-系统升级.md` → THEN 顶部有"历史文档"横幅，指向 `WORKFLOW` 与本 Plan
- WHEN 查 README 命令表、`--help`、CONTRIBUTING 退出码 → THEN 三处都含 4，且语义一致
- WHEN `pack-check` 运行 → THEN 断言发布包不含 `*.img`、`*.apk`、`*.so`

---

## 模块代码设计

> 设计单元按模块复制。`moduleKey` 在本 Spec 中唯一且稳定；设计锚不取代 `spec#S{n}.{m}` 行为条款。

### module-target-session：目标槽与会话钉

#### 能力与边界

| 项目 | 定义 |
|---|---|
| 目标贡献 | 让"哪个槽"由设备事实决定，并在 OTA 窗口内固化，防止 agent 或过期参数把闸门带偏 |
| 关联行为 | S1 全部条款 |
| 对外提供 | `ota-prepare` 解析目标并写钉；`gate` 读钉判定；`resolveTarget` 可独立测试 |
| 本模块负责 | 目标槽解析、钉的写入与读取、窗口关闭判定 |
| 外部负责 | 设备属性读取（`device.mjs`）、文件 I/O（`partitions.mjs`） |
| 本波范围 | 单设备单会话；不处理多设备并发 |

#### 数据结构与不变量

| 模型／类型 | 字段语义与输入输出 | 不变量与权威来源 | 生命周期／存储 |
|---|---|---|---|
| `Target` | `source`/`target` 两个槽字母 | `target ≠ source`（INV-6） | 单次命令内 |
| `SessionPin` | 源槽、目标槽、源 LK 摘要、开始时间 | 闸门必须与钉同源（INV-10） | 设备端文件，跨命令持久 |

#### 状态与生命周期

| 当前状态 | 事件及前置条件 | 下一状态／输出 | 失败或恢复路径 |
|---|---|---|---|
| 无钉 | prepare 解析成功 | 已钉（armed） | 写失败 → 退出 1，不启守护 |
| 已钉 | 活动槽变化 | 窗口关闭 | gate → NO-GO，重跑 prepare |
| 已钉 | gate 三项通过 | prepared | 人可以重启 |

#### 控制函数与副作用端口

| 函数／端口 | 输入 → 输出 | 控制语义 | 纯计算／副作用与失败合同 |
|---|---|---|---|
| `resolveTarget` | `(active, arg)` → `Target` 或错误 | 选择与校验 | 纯函数，不读环境 |
| `writePin` | `(port, pin)` → 回执 | 事务命令 | 写临时文件后原子替换；失败返回 false |
| `readPin` | `(port)` → `SessionPin` 或空 | 事实读取 | 缺失/损坏返回空，由调用方判 NO-GO |

#### 模块协作与代码落点

| 协作关系 | 提供方 → 消费方 | 接口与前后条件 | 代码位置／变更方式 |
|---|---|---|---|
| 槽解析 | `device.activeSlot` → `resolveTarget` | 输入为 prop 字符串 | `src/app.mjs` 调用，`src/model.mjs` 放类型 |
| 钉持久化 | `app` → `partitions` | 需 root | `src/partitions.mjs` 增 `readFile/writeFile` 能力 |

#### 交互与配置

| 触发／配置项 | 来源与判断条件 | 可观察输出／用户动作 | 继续条件 |
|---|---|---|---|
| `--target` | CLI 参数，缺省 `other` | 打印源槽/目标槽 | 非活动槽才继续 |
| `--yes` | CLI 开关 | 写钉前确认 | 非 TTY 且无 `--yes` 则退出 2 |

#### 验证锚点与演进边界

| 设计约束／风险 | 关联行为条款 | 真实入口与反例 | 需要的证据 |
|---|---|---|---|
| 过期钉导致误放行 | S1.9–S1.13 | gate 在重启后执行 | 退出 3 的文本与退出码 |
| 参数覆盖设备事实 | S1.4、S1.5 | `--target a` 且 active=a | 退出 2，无写入 |

### module-lk-forensics：取件与守护

#### 能力与边界

| 项目 | 定义 |
|---|---|
| 目标贡献 | 把"能启动的那份根"从源槽取出并自证，再交给守护在安装窗口内维持 |
| 关联行为 | S2、S4 |
| 对外提供 | `extract`、守护脚本参数 |
| 本模块负责 | 取件、读回校验、守护写回 |
| 外部负责 | OTA 本体（不归本工具） |
| 本波范围 | 只取 `lk`；不取 `init_boot`（已在 0.4 覆盖） |

#### 数据结构与不变量

| 模型／类型 | 字段语义与输入输出 | 不变量与权威来源 | 生命周期／存储 |
|---|---|---|---|
| `LkSource` | kind/path/digest | 读回摘要 == 源摘要（INV-7） | 单次会话产物 |
| 守护期望 | 源摘要 + 镜像路径 | 只写目标槽（INV-8） | 设备端进程，随重启消失 |

#### 状态与生命周期

| 当前状态 | 事件及前置条件 | 下一状态／输出 | 失败或恢复路径 |
|---|---|---|---|
| 无产物 | 取件成功 | 产物就绪 | 读回不一致 → 退出 1 |
| 守护未跑 | 启动成功 | 守卫中 | 启动失败 → 退出 1，gate 兜底 |

#### 控制函数与副作用端口

| 函数／端口 | 输入 → 输出 | 控制语义 | 纯计算／副作用与失败合同 |
|---|---|---|---|
| `extract` | `(port, slot, dest)` → `{ok,digest}` | 事务命令 | `dd` + 读回；失败不启守护 |
| `armWatcher` | `(port, slot, img)` → 进程 | 事务命令 | 已在跑则跳过；超时无进程判失败 |

#### 模块协作与代码落点

| 协作关系 | 提供方 → 消费方 | 接口与前后条件 | 代码位置／变更方式 |
|---|---|---|---|
| 取件 → 守护 | `extract` → `lk-watch.sh` | 产物存在且摘要已校验 | `scripts/lk-watch.sh` 读同一路径 |
| 取件 → 判定 | `extract` → `judgeLk` | 摘要作为 `sourceDigest` | `src/app.mjs` 串接 |

#### 交互与配置

| 触发／配置项 | 来源与判断条件 | 可观察输出／用户动作 | 继续条件 |
|---|---|---|---|
| `--lk-source` | 缺省 `active` | 打印源与摘要 | 取件成功 |
| 守护状态 | 进程探测 | "running / 已在跑 / 未起来" | 未起来则退出 1 |

#### 验证锚点与演进边界

| 设计约束／风险 | 关联行为条款 | 真实入口与反例 | 需要的证据 |
|---|---|---|---|
| 残件当根 | S2.5 | 读回摘要不一致 | 退出 1 且无守护进程 |
| 守护写错槽 | S4.1、S4.7 | slot 与目标不符 | 拒绝启动 |

### module-lk-policy：关系判定

#### 能力与边界

| 项目 | 定义 |
|---|---|
| 目标贡献 | 用"是否等于源槽 LK"替代"是否命中已知哈希"，让判据可移植 |
| 关联行为 | S3 |
| 对外提供 | 纯函数 `judgeLk` |
| 本模块负责 | 判定分支与文案 |
| 外部负责 | 事实采集（摘要、locked） |
| 本波范围 | 只判 `lk`；`init_boot` 仍沿用 0.4 规则 |

#### 数据结构与不变量

| 模型／类型 | 字段语义与输入输出 | 不变量与权威来源 | 生命周期／存储 |
|---|---|---|---|
| `JudgeContext` | sourceDigest/unlocked/isSource | 输入显式传入 | 单次调用 |
| `Verdict` | part/digest/label/decision/reason | STOP 不可被 `--force` 越过 | 单次调用 |

#### 状态与生命周期

| 当前状态 | 事件及前置条件 | 下一状态／输出 | 失败或恢复路径 |
|---|---|---|---|
| 未判定 | 摘要就绪 | ALLOW/WARN/STOP | 读不到 → STOP |

#### 控制函数与副作用端口

| 函数／端口 | 输入 → 输出 | 控制语义 | 纯计算／副作用与失败合同 |
|---|---|---|---|
| `judgeLk` | 四元输入 → `Verdict` | 判据 | 纯函数，无 I/O、无时钟 |
| `exitCodeOf` | verdict 列表 → 0/3 | 投影 | 有 STOP 即 3 |

#### 模块协作与代码落点

| 协作关系 | 提供方 → 消费方 | 接口与前后条件 | 代码位置／变更方式 |
|---|---|---|---|
| 摘要 → 判定 | `extract`/`sha256` → `judgeLk` | 摘要非空 | `src/policy.mjs` |
| 判定 → 退出码 | `judgeLk` → `cli` | STOP/WARN/ALLOW | `src/algorithms.mjs` |

#### 交互与配置

| 触发／配置项 | 来源与判断条件 | 可观察输出／用户动作 | 继续条件 |
|---|---|---|---|
| `--force` | CLI 开关 | 仅越过 WARN | STOP 仍拒绝 |

#### 验证锚点与演进边界

| 设计约束／风险 | 关联行为条款 | 真实入口与反例 | 需要的证据 |
|---|---|---|---|
| 放宽过头误放行 | S3.1–S3.4 | 原厂 LK / 已回锁 | STOP 用例 |
| 空哈希库不可用 | S3.2、S3.3 | 无 kit 设备 | ALLOW 用例 |

### module-contract-selfcheck：契约自检与明确拒绝

#### 能力与边界

| 项目 | 定义 |
|---|---|
| 目标贡献 | 让"缺什么"可自查，让"跨大版本"被明确拒绝而不是静默降级 |
| 关联行为 | S5、S6 |
| 对外提供 | `doctor`、退出码 4、文档一致性 |
| 本模块负责 | 环境自检、依赖矩阵、拒绝路径 |
| 外部负责 | 实际 OTA/刷写 |
| 本波范围 | 只读自检；不实现 vendor_boot |

#### 数据结构与不变量

| 模型／类型 | 字段语义与输入输出 | 不变量与权威来源 | 生命周期／存储 |
|---|---|---|---|
| `DoctorReport` | env/device/verbs | 只读，不写设备 | 单次命令 |
| `UpgradeKind` | minor/minor+lk/major | `major` 必须退出 4 | 单次命令 |

#### 状态与生命周期

| 当前状态 | 事件及前置条件 | 下一状态／输出 | 失败或恢复路径 |
|---|---|---|---|
| 未知环境 | doctor | 报告 + 0/2 | 缺项 → 2 |
| 请求 major | 参数解析 | 拒绝 | 退出 4，无需设备 |

#### 控制函数与副作用端口

| 函数／端口 | 输入 → 输出 | 控制语义 | 纯计算／副作用与失败合同 |
|---|---|---|---|
| `renderDoctor` | 环境事实 → 文本 | 投影 | 纯渲染 |
| `choosePlan` | kind → 计划或异常 | 选择 | `major` 抛 `UnsupportedPlan` |

#### 模块协作与代码落点

| 协作关系 | 提供方 → 消费方 | 接口与前后条件 | 代码位置／变更方式 |
|---|---|---|---|
| kind → 计划 | `cli` → `strategy` | 参数已解析 | `src/strategy.mjs` |
| 异常 → 退出码 | `strategy` → `cli` | 捕获 `UnsupportedPlan` | `src/cli.mjs` |

#### 交互与配置

| 触发／配置项 | 来源与判断条件 | 可观察输出／用户动作 | 继续条件 |
|---|---|---|---|
| `doctor` | 无参数 | 环境表 + 动词矩阵 | 只读 |
| `--kind` | CLI 参数 | major → 4 | 无需设备 |

#### 验证锚点与演进边界

| 设计约束／风险 | 关联行为条款 | 真实入口与反例 | 需要的证据 |
|---|---|---|---|
| 静默降级 | S6.1 | `--kind major` | 退出 4 且无设备动作 |
| 文档三处不一致 | S6.5 | README/help/CONTRIBUTING | 三处同文 |

> **生成后**：调用 `plan_track({ planName: "add-flash-upgrade-generalization-1" })` 将 Spec 路径同步到 PlanRecord 表。
