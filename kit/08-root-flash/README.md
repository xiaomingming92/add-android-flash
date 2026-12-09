# add-flash（原「一键刷 root」）

`init_boot` 写设备 + 判定能否安全重启。三种模式：常规刷活动槽 / 大版本升级预置对槽 / 只读体检。

> 它不是"刷机 zip"：本机没有自定义 recovery，zip 无处可刷。工具只是把手工 `fastboot` / `dd` 步骤固化。

## 实现

Node（ESM，`kit/tools/add-flash/*.mjs`），**零 npm 依赖**。
运行时钉在 **Node 26**：`package.json` 的 `volta.node = 26.13.1`，配套 `.node-version` / `.nvmrc` / `.npmrc`（`engine-strict=true`）。
低于 26 只告警（功能不依赖 26 的新特性）；要强制可设 `ADDFLASH_STRICT_NODE=1`。

```
add-flash/
├─ package.json   volta.node=26.13.1 · engines>=26.13.1 · scripts: status/verify/test
├─ .npmrc         engine-strict · package-lock=false · audit/fund=false · save-exact
├─ .node-version / .nvmrc   26.13.1
├─ kit/tools/add-flash/     model util device partitions policy strategy algorithms app cli
├─ kit/08-root-flash/       add-flash.cmd / .sh（启动器）· flash-root.cmd / .sh（兼容入口）
└─ tests/                   node:test 纯逻辑用例（npx 不必装包：node --test --test-isolation=none）
```

旧 Python / PowerShell 实现已移除；`flash-root.cmd` / `flash-root.sh` 保留为兼容入口。

## 用法

```bat
add-flash.cmd status             :: 设备/构建/槽 + 两槽 init_boot/lk 哈希与判定（只读）
add-flash.cmd verify             :: 判定是否可安全重启（需要 root）
add-flash.cmd gate               :: 重启前闸门：lk_a 补丁版 + init_boot_a 就绪 + misc 备份（需要 root）
add-flash.cmd                    :: 刷活动槽 init_boot（fastbootd）→ 重启 → 验证 su
add-flash.cmd restore            :: 活动槽写回原厂 init_boot（撤销 root）
add-flash.cmd upgrade --image X  :: OTA 写进对槽后、重启前，把 root 预置进对槽（不重启）
add-flash.cmd lk --image Y       :: 把补丁 lk 写进指定槽（搬根，高危）
```

通用选项：`--yes`（跳过确认）、`--dry-run`（只检查）、`--force`（越过 WARN 级判定）、
`--target other|a|b`（upgrade/lk 的目标槽，默认 other）。

旧 flag 仍然可用，会被映射成动词：

```
--verify  → verify     --upgrade --image X → upgrade --image X
--restore → restore    裸 --image X        → flash --image X
```

Node 不在 PATH 时：设 `ADDFLASH_NODE=<node.exe>`（Windows）或环境变量同名（POSIX）。

## 它做什么

```
1. 判断设备状态：adb / fastbootd / bootloader，各自走对应分支
2. 校验镜像：init_boot ≤ 8,388,608 B；打印 sha256
3. 活动槽：fastboot flash init_boot（必须 fastbootd，bootloader 会 unknown reason）
   对槽：  root + dd 写 init_boot_<slot>（fastboot 写不了对槽）
4. 写前必查 [ -b ]（否则 dd 会建普通文件，读回哈希还"一致"——假阳性）
5. 写后独立读回哈希复核；再跑一次 verify，判定两槽 LK/init_boot
```

## 退出码

| 码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | 动作失败（找不到设备 / 进不了 fastbootd / 刷写失败 / 校验不一致） |
| 2 | 用法错误（参数、需要 root、缺 `--yes`、目标槽 = 活动槽） |
| 3 | 判定危险（原厂 LK / 未知哈希），主动中止 |
| 4 | 未实现（跨大版本需要 vendor_boot 补丁） |

## 设计要点

- **分层**：`cli → app → strategy/policy/algorithms → device/partitions → util`，依赖单向。
- **幂等**：目标内容已一致则 `skip`，重复执行无副作用。
- **判据与动作分离**：写完不看 `dd` 返回码，只看读回哈希；复核再跑一次独立 `verify`。
- **不猜窗口**：工具只"写指定槽"，窗口判断交给人（或 `scripts/pd2509-ota-guard.ps1`）。
- 设计文档：`docs/add-flash-root-重构设计.md`（七维设计）。

## 注意

- 常规模式只写**活动槽**；对槽保持原厂 init_boot，作为 KSU 出问题的干净退路。
- **不要**手动 `fastboot flash boot`：本机 root 只改 `init_boot`。
- 跑刷写期间别中断（约 1.5–2 分钟）；中途打断会让设备停在 fastbootd，重跑即可。
