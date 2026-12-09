# add-flash 重构设计 v2 · 七维设计

日期：2026-12-09
状态：**设计中（骨架已落地，见 §12）**
工具：**`add-flash`** —— 目录 `kit\tools\add-coder\add_coder\`，入口 `add-flash`（`flash-root.py` 为兼容 shim）
范式：与 [add-coder](https://github.com/xiaomingming92/add-coder) 同一套（七维设计 + 分层 + 只做一件事）
原则：**分层，不做一个脚本包打天下**

> 七个维度不是并列的美化清单，是**七种"必须回答的问题"**：
> 业务模型问"什么算成立"、交互模型问"人怎么用"、数据模型问"什么是真的"、
> 数据流问"事实怎么变成结论"、控制函数问"哪些是纯的"、策略裁决问"谁定规矩"、
> 关键算法问"重复执行会怎样"。任何一维缺席，都会变成运行期的静默错误。

---

## 0. 定位与边界

| 项 | 内容 |
|---|---|
| 这个工具是什么 | 在**指定槽**上写 `init_boot`（root）、写 `lk`（搬根）、判定能否安全重启 |
| 不是什么 | 不是刷机框架、不管 OTA 下载/安装、不管防火墙、不管备份 |
| 边界外的邻居 | `pd2509-backup.ps1`（备份）、`pd2509-ota-guard.ps1`（LK 护栏）、`09-dm-guard`（防火墙）、时光荚/系统更新（OTA 本体） |

---

## 1. 业务模型

### 1.1 术语

| 术语 | 定义 |
|---|---|
| 槽（Slot） | A/B 两套启动位，各有一套 `lk/boot/vendor_boot/init_boot/vbmeta` |
| 补丁 LK | 用 Xingc 打补丁的 `lk`，它提供"解锁 + 可写"；官方 LK 与解锁态互斥 |
| 搬根 | 把**当前槽**的补丁 LK 写进**目标槽**，使目标槽的引导链成立 |
| 窗口 | OTA 已把新系统写进对槽、但设备**还没重启**的那段时间 |
| 预置 | 窗口内把 root（`init_boot`）写进目标槽 |

### 1.2 聚合

```
Device（聚合根，身份 = serial）
 ├─ Slot[a]  { lk, boot, vendor_boot, init_boot, vbmeta }   ← 实体
 ├─ Slot[b]  同上
 ├─ Build      { build_id, security_patch, arb_level }       ← 值对象
 └─ UpgradeSession { phase, target_slot, plan }              ← 会话（短生命周期）
```

- **聚合根 = Device**：任何写操作都要先确定"哪台设备、哪个槽"，不允许脱离 Device 单独操作分区。
- **Slot 是实体**：有身份（a/b），有状态（active / bootable / patched）。
- **Image 是值对象**：只有 `digest + size + 名称`，一旦算完不可变。

### 1.3 生命周期（UpgradeSession 状态机）

```
            ┌──────────┐  OTA 写入对槽   ┌──────────────┐
 idle ─────▶│ ota_done │────────────────▶│ pre_switch    │
            └──────────┘                 │ (窗口打开)     │
                                          └──────┬───────┘
                 搬根 + 预置 root（本工具的职责）   │
                                          ┌──────▼───────┐
                                          │ prepared      │  ← 复核通过才允许重启
                                          └──────┬───────┘
                                              重启 │
                                          ┌──────▼───────┐
                                          │ switched      │
                                          └──┬────────┬──┘
                                     验证通过│        │验证失败
                                          ┌──▼───┐ ┌──▼─────┐
                                          │ done │ │rollback│
                                          └──────┘ └────────┘
```

### 1.4 成立条件（每步的前置条件）

| 阶段 | 成立条件（不满足则不能进入） |
|---|---|
| `pre_switch` | 设备 adb 在线、**root 可用**、目标槽 ≠ 活动槽、目标槽 `lk` 判定为补丁版 |
| `prepared` | 目标槽 `init_boot` 哈希 == 本地镜像哈希；两槽 `lk` 判定均非 `lk_stock` |
| `switched` | `sys.boot_completed=1`、`unlocked: yes`、`slot == 目标槽` |
| `done` | `su -c id` 含 `uid=0` |

> 反例：`目标槽 lk = lk_stock` 时必须 **STOP**，不是 WARN——这是 INC-001 的成因而非建议。

---

## 2. 交互模型

### 2.1 视图（View）

| 视图 | 触发 | 内容 | 是否写设备 |
|---|---|---|---|
| `StatusView` | `status` | 设备/构建/槽/锁 + 两槽分区哈希一览 | 否 |
| `VerifyView` | `verify` | 判定表（分区、摘要、标签、决策）+ 总结论 | 否 |
| `PlanView` | `flash/upgrade/lk` 执行前 | 要写哪个槽、哪个分区、镜像摘要、**预期后果** | 否 |
| `StepView` | 执行中 | `[1/3]` 步骤、进度、失败原因 | 是 |
| `ResultView` | 执行后 | 复核结果、下一步动作（"可以重启"/"不要重启"） | 否 |

### 2.2 命令（动词矩阵）

| 动词 | 目标槽 | 通道 | 需要 root | 需要 `--yes` | 重启 |
|---|---|---|---|---|---|
| `status` | — | — | 否（只读 prop 用 shell） | 否 | 否 |
| `verify` | — | adb | **是**（读分区哈希） | 否 | 否 |
| `flash` | 活动槽 | fastbootd | 否（走 fastboot） | 是 | 是 |
| `restore` | 活动槽 | fastbootd | 否 | 是 | 是 |
| `upgrade` | 对槽（默认 other） | dd | **是** | **是** | **否** |
| `lk` | 指定槽 | dd | **是** | **是** | 否 |

### 2.3 反馈（退出码即契约）

| 码 | 语义 | 交互表现 |
|---|---|---|
| 0 | 成功 | 绿字 + 下一步提示 |
| 1 | 动作失败（设备/刷写/校验） | 红字 + 原因 + 建议命令 |
| 2 | 用法错误（参数、权限、缺 `--yes`） | 红字 + `--help` 指引 |
| 3 | **判定危险**（原厂 LK / 未知哈希） | **加粗 STOP** + 明确"不要重启" |
| 4 | 未实现（vendor_boot 方案） | 说明"跨大版本需要什么" |

### 2.4 页面状态（每个视图的允许动作）

```
无设备           → 只允许 status（提示接线/授权）
adb 有设备无 root → 允许 status；verify 需提示"授予 root"
有 root          → 全部允许（写操作前进入 PlanView）
PlanView         → 确认 / 取消（非 TTY 无 --yes 时默认取消）
StepView         → 不可取消（写分区是原子动作，取消=中断风险）
ResultView       → 只读
```

---

## 3. 数据模型

### 3.1 身份与版本

| 对象 | 身份 | 版本字段 |
|---|---|---|
| Device | `serial`（(已脱敏)） | `build_id`、`security_patch`、`arb_level` |
| Slot | `a` / `b` | `active?`、`bootable?`、`lk_digest`、`init_boot_digest` |
| Image | `sha256` | `size`、`kind`（init_boot / lk） |
| Plan | `name`（init-boot / lk+init-boot / vendor-boot） | `target_slot` |

### 3.2 不变量（Invariants）

| 编号 | 不变量 | 违反后果 | 由谁保证 |
|---|---|---|---|
| **INV-1** | 已解锁设备的**每一槽** `lk` 必须是补丁版 | 变砖（INC-001） | `policy` 判定 + `lk` 动词 |
| **INV-2** | 目标槽 `init_boot` 必须与目标系统同代（否则 root 不加载） | 无 root | `policy` WARN + 用户决策 |
| **INV-3** | 写入镜像 `size ≤ 分区容量`（init_boot 8 MiB） | 写坏/越界 | `partitions` 前置检查 |
| **INV-4** | 写后读回哈希 == 本地哈希 | 静默写坏 | `partitions` 写后校验 + `verify` 复核 |
| **INV-5** | 目标必须是**块设备**（`[ -b ]`） | 假阳性（dd 建普通文件） | `partitions.is_block` |
| **INV-6** | 活动槽 ≠ 目标槽（`upgrade` 场景） | 写正在使用的槽 | `cli` 参数校验 |

### 3.3 转换（允许的状态变更）

| 转换 | 触发 | 前置 | 后置 |
|---|---|---|---|
| `write_init_boot(slot, image)` | `upgrade` / `flash` | INV-3/5/6 | `slot.init_boot_digest = image.sha256` |
| `write_lk(slot, image)` | `lk` | INV-5 | `slot.lk_digest = image.sha256` |
| `switch_slot` | 重启（外部） | `prepared` | `active = target` |
| `restore_stock(slot)` | `restore` | 活动槽 | `init_boot_digest = stock` |

> 本工具**不实现** `switch_slot`：切槽由 OTA/重启完成，工具只负责"切之前把槽准备好"。这是有意的边界。

---

## 4. 数据流

### 4.1 五层

```
事实(Fact) ──▶ 判定(Verdict) ──▶ 计划(Plan) ──▶ 执行(Action) ──▶ 投影(Projection)
 只读采集        无副作用          纯选择          唯一有副作用      可重放
```

| 层 | 输入 | 输出 | 是否可 mock |
|---|---|---|---|
| Fact | adb/fastboot/文件 | `prop`、`hash`、`is_block`、`slot` | ✅（I/O 端口） |
| Verdict | Fact + Policy | `label`、`decision` | ✅ 纯函数 |
| Plan | Verdict + 意图 | 步骤列表（通道、分区、镜像） | ✅ 纯选择 |
| Action | Plan | 写入、重启 | ❌ 必须真机 |
| Projection | Fact（重新采集） | 表格/文案/退出码 | ✅ 纯渲染 |

### 4.2 数据结构

```python
@dataclass(frozen=True)
class Fact:            # 一次采集，不可变
    serial: str
    slot: str
    digests: dict[str, str | None]
    is_block: dict[str, bool]

@dataclass(frozen=True)
class Verdict:
    part: str
    digest: str | None
    label: str          # init_boot_stock / lk_xingc / unknown
    decision: str       # ALLOW / WARN / STOP
    reason: str

@dataclass(frozen=True)
class Plan:
    name: str
    target_slot: str
    steps: tuple[Step, ...]
```

### 4.3 例子：一次 `upgrade` 的完整数据流

```
意图: 29.10 已写进对槽，现在要把 root 预置进去
  │
  ├─ Fact:    slot=_b, target=other→a, lk_a=748a4e10…(补丁), init_boot_a=6675f5c7…(原厂),
  │           is_block(init_boot_a)=True, 电池 80%, 版本 19.11
  ├─ Verdict: lk_a → ALLOW（补丁版）；init_boot_a → ALLOW（仅提示将覆盖）
  ├─ Plan:    InitBootPlan(target=a, image=init_boot_ksu_2910.img) → 1 step: dd
  ├─ Action:  push → dd → 读回 4bbae643…（== 期望）
  └─ Projection: VerifyView 表 + "可以重启" + 退出码 0
```

---

## 5. 控制函数

### 5.1 五类

| 类别 | 定义 | 例子 | 纯度 |
|---|---|---|---|
| **纯判据** | 只有输入→判定，无 I/O | `classify(digest, known)`、`slot_is_active(slot, ctx)`、`can_write(channel, slot)` | 纯 |
| **迁移** | 状态机的一条边 | `mark_prepared(session)`、`to_rollback(session)` | 纯（不落盘） |
| **命令** | 产生副作用 | `write_partition(...)`、`reboot(...)` | 不纯 |
| **投影** | 把 Fact 渲染成视图 | `render_verify(facts, verdicts)`、`exit_code_of(decision)` | 纯 |
| **I/O 端口** | 抽象外部世界 | `AdbPort`、`FastbootPort`、`FsPort` | 可替身 |

### 5.2 签名清单

```python
# 纯判据
def classify(digest: str | None, known: Mapping[str, str]) -> str
def decide(part: str, label: str) -> Decision
def choose_channel(target: str, active: str) -> str        # "fastbootd" | "root-dd"
def choose_plan(kind: str) -> type[UpgradePlan]

# 命令
def write_block(port: AdbPort, part: str, image: Path, expect: str) -> Result
def flash_fastboot(port: FastbootPort, part: str, image: Path) -> Result

# 投影
def render_verify(facts: Fact, verdicts: Sequence[Verdict]) -> str
def exit_code(decisions: Sequence[Decision]) -> int

# I/O 端口（协议）
class AdbPort(Protocol):
    def shell(self, cmd: str) -> str: ...
    def su(self, cmd: str) -> str: ...
```

### 5.3 纯度规则

- 判据/迁移/投影**不得**调用 `subprocess`、不得读文件、不得读时钟。
- 所有 `subprocess` 只允许出现在 `device.py` / `partitions.py`（I/O 端口实现）。
- 于是 §9 的回归用例可以在**没有手机**的情况下跑掉一半。

---

## 6. 策略裁决

### 6.1 政策表（唯一权威）

| 对象 | 判定 | 决策 | 呈现 |
|---|---|---|---|
| `lk_*` = `lk_stock` | 解锁态 + 原厂 LK | **STOP** | "不要重启；先 restore-lk" |
| `lk_*` = `unknown`/读不到 | 可能是目标版本原厂 LK | WARN | "加 --force 才继续" |
| `lk_*` = `lk_xingc` | 补丁版 | ALLOW | 绿 |
| `init_boot_*` 任意 | 只影响 root | ALLOW | 提示"覆盖原厂" |
| 分区不是块设备 | 名错/权限缺 | STOP | "分区名不对" |

### 6.2 选择策略

```python
# 通道
active == target → FastbootdChannel     # 官方通道优先
active != target → RootDDChannel        # 对槽只能 dd

# 方案
kind == "minor"   → InitBootPlan        # 同 OS 大版本：只装 init_boot
kind == "minor+lk"→ LkPlusInitBootPlan  # 还要现场搬 lk
kind == "major"   → VendorBootPlan      # 跨大版本：未实现，退出 4
```

### 6.3 禁止项（策略不得做的事）

| 禁止 | 原因 |
|---|---|
| 持有 `Device` 实例 | 策略变成有状态 → 无法复现、无法测试 |
| 记录/缓存事实（hash、prop） | 证据必须每次现采，否则会拿旧哈希做新判定 |
| 执行过程（写分区、重启） | 策略只输出决定，执行由控制函数负责 |
| 直接读文件/环境变量 | 输入必须显式传入，保证纯函数 |

> 一句话：**策略只回答"该不该、用哪条"，不回答"现在的世界是什么"、也不动手。**

---

## 7. 关键算法

### 7.1 幂等写

```python
def ensure_partition(port, part, image, expect):
    if port.sha256(part) == expect:     # 已经是目标内容
        return SKIPPED                  # 不重写，省一次 8 MiB 写
    return port.write(part, image, expect)
```

- 判据：**读回哈希 == 镜像哈希** 才算成功（不看 dd 的返回码）。
- 重复执行同一命令 → 第二次 `SKIPPED`，对设备无副作用。
- 写入前必查 `is_block`（INV-5），否则 `dd` 会建普通文件造成假阳性。

### 7.2 窗口判定

窗口 = `现在还在旧槽跑` **且** `对槽已经被 OTA 写过`。可观测事实：

| 事实 | 怎么取 | 含义 |
|---|---|---|
| `ro.boot.slot_suffix` | getprop | 当前从哪个槽启动 |
| 对槽 `init_boot`/`system` 是否存在且可读 | `[ -b ]` + 读哈希 | OTA 写过对槽 |
| `sys.boot_completed` | getprop | 旧系统是否已起来（root 可用） |
| 对槽构建号 | 需读 `system` 里的 build.prop（可选） | 确认对槽是新版本 |

> 本工具**不猜窗口**：只执行"把指定镜像写进指定槽"，窗口的判断交给人和 `ota-guard`（它读 `lk_a` 哈希）。

### 7.3 成本模型

| 动作 | 数据量 | 时间 | 失败代价 |
|---|---|---|---|
| 读两槽四个哈希 | ~48 MiB 读 | 1–3 s | 无 |
| 写 `init_boot` | 8 MiB | <1 s | 可重写，低 |
| 写 `lk` | 16 MiB | <2 s | **高**（写坏=启动链废） |
| 一次完整 OTA | 13 GiB | 20–40 min | 数据全丢（跨版本） |

⇒ 设计含义：**lk 写入必须先 STOP 级判定 + 二次确认；init_boot 可以幂等重试。**

### 7.4 投影渲染

表格按**显示宽度**对齐（中文占 2 列）：

```python
def disp_width(s): return sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in s)
def pad(s, w):     return s + " " * (w - disp_width(s))
```

---

## 8. 七维 ↔ 模块映射

### 8.1 命名体系（`add-` 前缀）

本项目作者即 `add-coder` 作者，命名统一走 `add-` 前缀。规则：

| 层 | 规则 | 例子 |
|---|---|---|
| 用户可见的命令 / 脚本 / 产物 | **`add-` + 小写连字符** | `add-flash`、`add-flash.cmd`、`add-flash.sh`、`add-guard`、`add-inspect` |
| 代码目录 | **`kit/tools/add-flash/`**（连字符，跟命令同名） | `kit/tools/add-flash/cli.py` |
| Python 包名 | `add_flash`（下划线）——目录名带连字符不是合法标识符，由入口用 `importlib` 注册成包 | 见 §8.2 |
| Python 模块 | **不再重复前缀**（目录已带 add） | `model.py`、`device.py` |
| 类 / 函数 | 不加前缀（避免 `addDevice` 这种噪音） | `Device`、`Policy`、`ensure_partition` |

> 理由：`add_flash/add_device.py` 是双重前缀，读起来像口吃。**前缀是"交付物"的标识，不是"每个标识符"的标识。**

### 8.2 入口与实现（Node ESM）

```
kit/tools/add-flash/            ← 目录名 = 命令名（连字符），实现语言 = Node（ESM，无 npm 依赖）
├─ model.mjs      util.mjs      device.mjs     partitions.mjs
├─ policy.mjs     strategy.mjs  algorithms.mjs
├─ app.mjs                       控制函数
├─ cli.mjs                       交互模型（含旧 flag 翻译）
└─ add-flash.mjs                 入口：`process.exitCode = await main()`

kit/08-root-flash/
├─ add-flash.cmd / add-flash.sh  启动器（纯 ASCII；支持 ADDFLASH_NODE 覆盖 node 路径）
└─ flash-root.cmd / flash-root.sh 兼容入口（转调 add-flash）
```

为什么从 Python 换 Node：

| 原因 | 说明 |
|---|---|
| 与 add-coder 范式一致 | 上游 `add-coder` 的 hooks / MCP server 都是 ESM（`.mjs`），同一套工具链，不用维护两种运行时 |
| 无第三方依赖 | 只用 `node:fs` / `node:path` / `node:child_process` / `node:crypto`，拷到哪都能跑 |
| 目标运行时 | **Node 26**（Volta pin：`package.json` → `volta.node = 26.13.1`；配套 `.node-version` / `.nvmrc` / `.npmrc`） |
| 版本强制 | `.npmrc` 里 `engine-strict=true`，`engines: >=26.13.1 <27`；运行期低于 26 只告警，`ADDFLASH_STRICT_NODE=1` 可硬失败 |

**坑（与语言无关）**：

1. 目录名带连字符不能作为 Python 包名（所以当初要 `importlib` 绕）；Node 里没有这个概念，`import "./cli.mjs"` 直接用。
2. `.cmd` 启动器**必须是纯 ASCII**——batch 文件按 GBK 解码，UTF-8 中文的尾字节可能是 `|`/`&`/`)`，会把命令行拆坏。
3. 受限沙箱里 `spawnSync` 的管道会 `EPERM`，`util.run()` 里做了回退：把输出重定向到临时文件再读，行为一致。

### 8.3 维度 ↔ 文件

| 维度 | 落点 | 关键类型 |
|---|---|---|
| 业务模型 | `app.py`（会话与阶段）+ 本文 §1 | `Device`、`Slot`、`UpgradeSession` |
| 交互模型 | `cli.py` | 动词表、`StatusView/VerifyView/PlanView` |
| 数据模型 | `model.py` | `Fact`、`Verdict`、`Plan`、`Slot`、`Image` |
| 数据流 | `app.py` 的 `preflight→judge→plan→execute→recheck` | 五段管道 |
| 控制函数 | `device.py`、`partitions.py`、`policy.py` | 端口 + 纯判据 + 命令 |
| 策略裁决 | `policy.py`（表）、`strategy.py`（选路） | `Policy`、`choose_channel/plan` |
| 关键算法 | `algorithms.py` | `ensure_partition`、`render_verify`、`table` |

---

## 9. 回归用例（按维度标注）

| # | 用例 | 覆盖维度 | 期望 |
|---|---|---|---|
| 1 | 无设备 | 交互 | 退出 1 |
| 2 | 无 root 调 `verify` | 数据流 | 退出 2 |
| 3 | `upgrade` 目标槽 = 活动槽 | 不变量 INV-6 | 退出 2，不写 |
| 4 | 目标槽 `lk` = 原厂 | 策略 | 退出 3，不写 |
| 5 | 分区名不存在（假阳性回归） | 不变量 INV-5 | 退出 1，**不得**打印"校验一致" |
| 6 | 写后读回不一致 | 不变量 INV-4 | 退出 1 + "不要重启" |
| 7 | 重复执行同一 `upgrade` | 幂等 | 第二次 `SKIPPED`，无写入 |
| 8 | `vendor_boot` 方案 | 策略 | 退出 4，说明缺什么 |
| 9 | 非 TTY 且无 `--yes` | 交互 | 退出 2，不写 |
| 10 | 已知镜像哈希库缺失 | 数据模型 | 判定全部 `unknown` → WARN/STOP，不误放行 |

---

## 10. 迁移顺序

1. 本文档（设计） ✅
2. 包目录 `kit/tools/add-flash/` + 入口 shim ✅
3. `model.py` + `util.py`（纯数据 + 工具）✅
4. `device.py` / `partitions.py`（I/O 端口，含 `is_block`）✅
5. `policy.py` + `algorithms.py`（判定与幂等写）→ `verify` 已跑通（真机）✅
6. `strategy.py`（通道/方案选路）+ `cli.py`（动词 + 兼容旧 flag）✅
7. 下一步：`upgrade` 真机演练（需等 29.10 写进对槽的窗口）、`vendor_boot` 方案仍为退出 4

每一步都可回退；第 5 步完成后已能脱离真机跑用例 3/4/5/10。

---

## 11. 明确不做（YAGNI）

- 不合并 `ota-guard` / `dm-guard` 进 `add-flash`：不同域（防火墙/开机脚本 vs 刷分区），合并只会让依赖变脏；它们各自叫 `add-guard`。
- 不做通用刷机框架、不做多机型 profile。
- 不引第三方依赖（纯标准库，Windows/Linux 通用）。
- 不做 GUI/Web；交互只到 CLI + 明确的退出码契约。
- 不实现 `switch_slot`：切槽属于 OTA/重启，本工具只"准备槽"。

---

## 12. 落地现状（2026-12-09）

### 12.1 目录

```
kit/tools/add-flash/          Node ESM，9 个文件
├─ model.mjs util.mjs device.mjs partitions.mjs policy.mjs
├─ strategy.mjs algorithms.mjs app.mjs cli.mjs add-flash.mjs
kit/08-root-flash/
├─ add-flash.cmd / .sh   启动器（纯 ASCII；ADDFLASH_NODE 可覆盖 node 路径）
└─ flash-root.cmd / .sh  兼容入口（转调 add-flash）
```

入口命令：`node add-flash.mjs status|verify|flash|restore|upgrade|lk`；
旧 flag（`--verify/--upgrade/--restore/--image`）在 `cli.mjs` 的 `legacy()` 里翻译。
仓库：`add-flash`（git，分支 `feature/vivo-PD2509`）。

### 12.2 真机实测（19.11 / _b / unlocked / root）

```
分区         哈希                       标签             决策   理由
init_boot_a  6675f5c7…0a278a3e  init_boot_stock  ALLOW  只影响 root，不影响开机
lk_a         748a4e10…8b3638a1  lk_xingc         ALLOW  补丁版
init_boot_b  4bbae643…0a202076  init_boot_ksu19  ALLOW  只影响 root，不影响开机
lk_b         748a4e10…8b3638a1  lk_xingc         ALLOW  补丁版
ALLOW：状态正常
```

### 12.3 被实测抓到的四个"静默失败"

| # | 现象 | 根因 | 修法 | 落在哪一层 |
|---|---|---|---|---|
| 1 | `dd` 往 `/dev/block/by-name/init_boot_active` 写出普通文件，读回哈希"一致" | 没有"目标必须是块设备"的前置条件 | `is_block()` 前置检查 | 原语（partitions） |
| 2 | `--slot active` 在 `--upgrade` 下未被拦截 | 参数语义在流程内临时解析 | `_prepare_target()` 独立校验 | 交互 + 控制 |
| 3 | 所有标签显示"未知" | `KIT = parents[4]` 多退一层，known 哈希库为空 | `parents[2]` | 控制（路径） |
| 4 | 表格列粘在一起 | `table()` 拼接无列间距 | 加 2 空格 gap | 算法（投影） |

四个都是"不报错但结果错"，正好验证 §1 的论点：分层是为了让"判断"和"动手"分开。

### 12.4 待办

- `add-flash backup`（把 `pd2509-backup.ps1` 的 9 分区备份并进来，同域）
- `add-guard`（把 `pd2509-ota-guard.ps1` / `09-dm-guard` 归到独立工具，不同域不与 add-flash 合并）
- 用例 1/2/6/7/8/9 补自动化测试（3/4/5/10 已可在纯逻辑层覆盖）
