# 生态联动（add- 范式）

> 同一套范式（[add-coder](https://github.com/xiaomingming92/add-coder)）下，按设备/版本拆成多个仓库。
> 机器可读版本：[`ecosystem.json`](../ecosystem.json)。

## 1. 现在有哪些

| 项目 | 角色 | 设备 | 覆盖版本 | 运行时 |
|---|---|---|---|---|
| [add-coder](https://github.com/xiaomingming92/add-coder) | 范式主仓（七维设计 / hooks / agents / rules） | — | — | Node 26 |
| **add-flash**（本仓） | 工具：分区写槽 + 升级保 root | vivo PD2509（X300 / MT6993） | 16.0.19.11 / 28.36 / 29.10 / 30.20 | Node 26（volta 26.13.1） |
| [htc_g13_extra_time](https://github.com/xiaomingming92/htc_g13_extra_time) | 工具 / 记录：HTC G13 多版本 | HTC G13（Wildfire S） | 10+ | 待确认 |

跨度不小：一台 2026 年的 vivo，一台 2011 年的 HTC，中间隔了十几个系统版本、三套分区方案
（A/B + fastbootd / 单槽 + recovery / A-only SAR），但**踩的是同一类问题**。

## 2. 为什么能联动：共同的那几个"物理事实"

不管哪台机器、哪个版本，下面的东西是恒定的，所以范式可以复用：

| 事实 | 在 vivo PD2509 上 | 在 HTC G13 这类老机上 |
|---|---|---|
| 引导链是**分段**的（LK/ABL → boot → system） | LK 负责选槽与校验 | HBOOT 负责，无槽位概念 |
| **"能不能开机"和"有没有 root"是两件事** | LK/vendor_boot 管开机；init_boot 管 root | boot.img 一块管两件事 |
| 版本升级会**覆盖**引导链与 root 载体 | OTA 写整套镜像（含 lk） | RUU/OTA 覆盖 boot 与 system |
| **窗口**：升级已写、尚未重启 | 系统更新提示"立即重启"那一刻 | recovery 刷完、尚未 reboot 那一刻 |
| 写分区前必须确认**目标是块设备** | `[ -b /dev/block/by-name/x ]` | `[ -b /dev/block/mmcblk0pN ]` |

最后一行不是比喻：`dd` 写错路径会**凭空建一个普通文件**，读回哈希还"一致"——这个假阳性在两边都会咬人。
所以 `add-flash` 把它固化成不变量 INV-5，而不是靠注释提醒。

## 3. 接入清单（新开一个 `add-xxx` 时照抄）

1. `package.json`：`type: module`、`engines.node >= 26.13.1 <27`、`volta.node`、`bin`、`exports`、`files`
2. `.npmrc`：`engine-strict=true`、`package-lock=false`、`audit/fund=false`、`save-exact=true`
3. `.node-version` / `.nvmrc`
4. 目录：`src/`（实现）、`bin/`（入口）、`docs/`（七维设计）、`tests/`（纯逻辑）
5. 七维设计文档：业务模型 / 交互模型 / 数据模型 / 数据流 / 控制函数 / 策略裁决 / 关键算法
6. `scripts/pack-check.mjs`：发布前自检（没有 npm 也能跑）
7. `ecosystem.json`：把自己加进 `projects`，并给 `versions` 列表
8. 提交前跑：`node --test --test-isolation=none tests/*.test.mjs` 与 `node scripts/pack-check.mjs`

## 4. 跨仓库的"联动"具体指什么

- **同一套不变量**：`is_block` / 写后读回 / 目标槽 ≠ 活动槽——两边代码里同名、同语义；
- **同一套退出码契约**：0 成功 / 1 动作失败 / 2 用法 / 3 判定危险 / 4 未实现；
- **同一张版本表结构**（build / patch / lk size / ARB / hardware-device），换设备只换值；
- **同一份接入清单**：新设备不用重新发明目录与发布方式。

> 结论：跨 10 多个版本联动的不是"代码"，是**判据与边界**。代码一次一套，判据到处复用。
