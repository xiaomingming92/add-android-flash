# add-flash

> vivo X300（PD2509 / V2509A / MT6993）的 **升级保 root** 工具：只写最小必要分区，
> 每一步都能判定、能回滚；不做整包刷写，不碰用户数据。

- npm：`@add-coder/add-flash`（Node 26 / Volta pin `26.13.1`）
- 仓库：`add-android-flash` ｜ 包：`add-flash` ｜ 命令：`add-flash`
- 状态：**PD2509B_A_16.0.29.10.W10 实测通过**（解锁 + KernelSU + 双槽补丁 LK）
- 许可：MIT

---

## 0. 最直接的价值：算力

出厂时大核被压在 **2.45 GHz（硬件满频 4.21 GHz 的 58%）**；这里可以跑满：

| 项 | 原厂 | 开启后 |
|---|---|---|
| 大核上限 | 2.45 GHz（58%） | **4.21 GHz（100%）** |
| 中核 / 小核 | 2.50 / 2.10 GHz | 3.50 / 2.70 GHz |

```bash
add-flash perf on      # 开启（开机自启）
add-flash perf status  # 看当前上限、温度、相对原厂的百分比
add-flash perf off     # 一键回退原厂
```

越过热阈值会按实测曲线**动态降频**（不是把上限永久砍掉），依据见
[`docs/PERF-性能上限排查.md`](docs/PERF-性能上限排查.md) 与
[`docs/PERF-温控实测-v2.md`](docs/PERF-温控实测-v2.md)。

> 持续满载温度一定会升，这是物理限制；本工具不承诺跑分提升，只承诺"上限回到硬件规格"。

## 0.1 立场与边界

我们只主张**本来就属于硬件规格之内**的能力，不越界、不侵占：

| 边界 | 我们的做法 |
|---|---|
| **能力范围** | 4.21 / 3.50 / 2.70 GHz 是这颗 SoC 的规格；我们只把被策略压掉的部分恢复，**不是超频** |
| **设备范围** | 只操作**自己的设备**，且前提是已解锁、已有 root；不提供解锁/绕过签名的方法 |
| **分发边界** | 不重分发厂商固件与二进制；不复制第三方代码（AGPL 不进 MIT 仓库） |
| **授权边界** | 不破解授权、不绕过付费、不植入推广 |
| **责任边界** | 每一步都可回退（`perf off` / `restore`）；风险与后果由使用者自担 |
| **署名边界** | 上游贡献者逐一登记（见 `docs/REFS-参考资料登记.md` §八） |

> **各自边界清楚、权利义务明确、互不侵犯**——这是把事做久的唯一方式。
> 越界获利只会让后来者无路可走。

---

## 1. 它解决什么问题

A/B 设备的系统升级有三个坑，社区方案大多只解决一个：

| 坑 | 后果 | 本工具的对策 |
|---|---|---|
| 官方 OTA 会覆盖目标槽的 `lk` | **已解锁 + 原厂 LK = 变砖**（写入能力丢失） | `lk` 守护脚本，200ms 轮询，安装期把补丁 LK 改回去 |
| 官方 OTA 不注入 `init_boot` | 升级完就丢 root | `ota-finish`：取原厂 `init_boot` → KSU 打补丁 → 写回 |
| 重启前没验证 | 带着错误状态进新系统 | `gate`：三项闸门（LK / init_boot / misc 备份）全绿才允许重启 |

实测记录（19.11 → 29.10 全程）见 [`docs/RECORD-19.11-to-29.10-升级实录.md`](docs/RECORD-19.11-to-29.10-升级实录.md)。

---

## 2. 快速开始

```bash
npm i -g @add-coder/add-flash

add-flash status                  # 只读：设备 / 构建 / 槽 + 两槽 init_boot/lk 哈希
add-flash verify                  # 只读：当前是否可安全重启（需要 root）
add-flash gate                    # 重启前闸门（需要 root）
```

工具默认在自身目录下找 `kit/`（`01-stock` / `02-custom` 等）；也可显式指定：

```bash
ADDFLASH_KIT=/path/to/kit add-flash status
```

---

## 3. 命令

| 动词 | 作用 | 需要 root |
|---|---|---|
| `status` | 设备/构建/槽 + 两槽哈希与判定（只读） | 否 |
| `doctor` | 只读自检：环境 / kit / 设备 / 运营商 DM / 开机脚本 / 动词×依赖 | 否 |
| `verify` | 判定能否安全重启 | 是 |
| `gate` | 重启前闸门：读会话钉判窗口 + `lk`/`init_boot`/`misc` | 是 |
| `flash` | 刷活动槽 `init_boot`（走 fastbootd）→ 重启 → 验证 root | 是 |
| `restore` | 活动槽写回原厂 `init_boot`（撤销 root） | 是 |
| `upgrade` | 把 root 写进**对槽**（OTA 目标槽），不重启 | 是 |
| `lk` | 把 `lk` 写进指定槽（搬根，高危；`--lk-source active` 时设备内直搬） | 是 |
| `ota-prepare` | 升级前：解析目标槽 + 写会话钉 + 备份 `misc` + 起 LK 守护 | 是 |
| `ota-finish` | 升级后：取 `init_boot` → `ksud boot-patch` → 写回 → 复核 | 是 |
| `perf` | 性能上限与温控适配：`perf on` / `perf off` / `perf status` | 是 |
| `assets` | 列出设备侧冗余副本（自救时该 dd 哪个） | 是 |
| `ota-ban` | 阻断系统更新检查（按 UID 封出站 + 30s 自愈） | 是 |

选项：`--image`、`--target`、`--lk-source active|file`、`--kind minor|minor+lk|major`、`--expect-init-boot`、`--yes`、`--dry-run`、`--force`、`--fix`。

退出码：`0` 成功 / `1` 失败 / `2` 用法或前置条件不满足 / `3` 判定为危险（拒绝执行） / `4` 未实现（跨大版本需修补 `vendor_boot`）。

---

## 4. 两条典型工作流

### 4.1 升级保 root

```bash
add-flash ota-prepare --target other  # 解析目标槽、写会话钉、备份 misc、起 200ms 守护
#  → 设置 → 系统升级 → 本地升级 → 选全量包（装完先别重启）
add-flash gate                        # 重启前：读会话钉，判窗口 + lk/init_boot/misc
# → 全绿后再手动重启
add-flash ota-finish --target a       # 重启后（无 root 先临时提权）：取件 → 打补丁 → 写回 → 复核
```

⚠️ 虚拟 A/B 的硬约束：**OTA 合并后旧槽的逻辑分区会被删除**，升级事实上是不可逆的。
详见 [`docs/WORKFLOW-解锁机的定制升级.md`](docs/WORKFLOW-解锁机的定制升级.md)。

### 4.2 性能上限恢复 + 温控适配

```bash
add-flash perf status     # 看当前上限 / 温度 / keeper 状态
add-flash perf on         # 恢复硬件满频（2.7/3.5/4.21 GHz）+ 按温度分带
add-flash perf off        # 恢复原厂（2.1/2.5/2.45 GHz）
```

原理与实测数据：厂商把大核上限压在 **58%**（2.45/4.21 GHz），
入口是 `/proc/powerhal_cpu_ctrl/perfserv_freq`（三元组 `<cpu> <min> <max>`）。
详见 [`docs/PERF-性能上限排查.md`](docs/PERF-性能上限排查.md) 与
[`docs/PERF-温控实测-v2.md`](docs/PERF-温控实测-v2.md)。

---

## 5. 文档索引

**主线（建议按顺序读）**

| 文档 | 内容 |
|---|---|
| [`docs/RECON-解锁前基线.md`](docs/RECON-解锁前基线.md) | **动手前先读**：采什么、阈值怎么判、什么不可再生 |
| [`docs/RECORD-19.11-to-29.10-升级实录.md`](docs/RECORD-19.11-to-29.10-升级实录.md) | 一次完整升级的实录（含失败路线与哈希） |
| [`docs/WORKFLOW-解锁机的定制升级.md`](docs/WORKFLOW-解锁机的定制升级.md) | 解锁机 vs 未解锁机的路线分界、四阶段流程 |
| [`docs/PRINCIPLE-升级保root的底层原理.md`](docs/PRINCIPLE-升级保root的底层原理.md) | 引导链与 A/B 的底层原理 |
| [`docs/HANDBOOK-系统升级.md`](docs/HANDBOOK-系统升级.md) | 升级手册（官方直链 + sha256 + 常见故障） |

**性能与温控**

| 文档 | 内容 |
|---|---|
| [`docs/PERF-性能上限排查.md`](docs/PERF-性能上限排查.md) | 58% 上限的定位过程与最终写入口 |
| [`docs/PERF-温控实测-v2.md`](docs/PERF-温控实测-v2.md) | 冷基线扫频、饱和点、v3 适配函数与验证 |
| [`docs/PERF-满载耐久实测.md`](docs/PERF-满载耐久实测.md) | 满载 6 分钟的频率/温控/温度曲线 |

**安全与事故**

| 文档 | 内容 |
|---|---|
| [`docs/SECURITY-SystemHelper-实测与处置.md`](docs/SECURITY-SystemHelper-实测与处置.md) | 运营商遥测组件的实测与处置 |
| [`docs/MODULE-月虹一键隐藏-v5.5.5-解读.md`](docs/MODULE-月虹一键隐藏-v5.5.5-解读.md) | 一个隐藏模块的行为解读 |
| [`docs/INCIDENTS-事故登记.md`](docs/INCIDENTS-事故登记.md) | 事故与踩坑登记（INC-xxx） |

**工程与背景**

| 文档 | 内容 |
|---|---|
| [`docs/add-flash-root-重构设计.md`](docs/add-flash-root-重构设计.md) | 工具本体的七维设计（业务/交互/数据/流/控制/裁决/算法） |
| [`docs/ASSESSMENT-29.10-升级评估.md`](docs/ASSESSMENT-29.10-升级评估.md) | 29.10 升级前的风险评估 |
| [`docs/PROJECT-SUMMARY.md`](docs/PROJECT-SUMMARY.md) | 项目总览 |
| [`docs/TOOLS-工具与开源项目清单.md`](docs/TOOLS-工具与开源项目清单.md) | 本地工具清单（路径 / 哈希 / 性质） |
| [`docs/REFS-参考资料登记.md`](docs/REFS-参考资料登记.md) | 酷安 / GitHub / 镜像站 / 文章的登记与局限说明 |
| [`docs/ASSETS-本地资产清单与生成方法.md`](docs/ASSETS-本地资产清单与生成方法.md) | 不入库的资产：清单、生成脚本、维护方法 |
| [`docs/OPS-阻止系统更新检查.md`](docs/OPS-阻止系统更新检查.md) | 按 UID 阻断更新检查：原理、验证、限制 |
| [`docs/ROOT-切换KernelSU分支.md`](docs/ROOT-切换KernelSU分支.md) | 官方 / Next / vivo 三分支切换与回滚（实测坑） |
| [`docs/LOG-2026-12-11-KernelSU事故与工具加固.md`](docs/LOG-2026-12-11-KernelSU事故与工具加固.md) | 一次真实事故的时间线、根因与由此确立的纪律 |
| [`docs/README-NEBUMTK-解锁记录与最佳实践.md`](docs/README-NEBUMTK-解锁记录与最佳实践.md) | 解锁过程记录 |
| [`docs/ECOSYSTEM.md`](docs/ECOSYSTEM.md) | 同一 `add-` 范式下的其它项目 |
| [`docs/firmware-sha256.txt`](docs/firmware-sha256.txt) | 固件哈希清单（不含固件本体） |

---
## 6. 安全边界

- **只用已解锁设备**。未解锁设备请勿套用本文档中的任何写分区操作。
- `lk` 是"写权限的载体"：已解锁却刷入原厂 LK 会进入"循环重启 + 写入被拒"状态（INC-001）。
- `perf on` 会接管温控：热的时候按实测曲线降频，但**持续满载温度一定会上来**，这是物理限制。
- 工具默认**只读优先**：`status` / `verify` / `gate` 不写设备；写操作都要 `--yes` 或交互确认。
- `ota-ban` 拦的是 updater 整个出站通道（含本地升级）；**要做本地升级前先 `add-flash ota-ban off`**。

> **来源说明**：文中所有固件与工具地址都指向公开渠道（vivo 官方 OTA CDN、酷安、GitHub）；
> 本项目不破解加密、不绕过签名、不分发厂商二进制，也没有做逆向工程。
> 详见 [`NOTICE.md`](NOTICE.md)。

---

## 7. 不包含什么（以及怎么自己生成）

为遵守许可与体积约束，仓库**不包含**二进制资产，但每一项都有可执行的生成方法：

| 资产 | 获取方式 |
|---|---|
| vivo 固件全量包 | 官方直链 + sha256，见 [`docs/HANDBOOK-系统升级.md`](docs/HANDBOOK-系统升级.md)、[`docs/firmware-sha256.txt`](docs/firmware-sha256.txt) |
| 设备分区镜像（lk / boot / init_boot / vbmeta / misc） | `scripts/dump-assets.sh`（root 下一键 dump + 生成 manifest） |
| KSU 修补后的 `init_boot` | `ksud boot-patch`（`add-flash ota-finish` 内部即调用它） |
| 平台工具 `adb` / `fastboot` | Android SDK Platform-Tools（自行安装） |
| 第三方 APK / 漏洞 payload | 各自官方渠道；仓库只记录用途与版本 |

**完整清单、已知参照哈希、升级后的维护步骤**：
[`docs/ASSETS-本地资产清单与生成方法.md`](docs/ASSETS-本地资产清单与生成方法.md)。

仓库里的 `kit/` 只保留**脚本与说明**；本地放入固件与工具后即可使用。

---

## 8. License

MIT。第三方组件声明见 [`NOTICE.md`](NOTICE.md)。

## 9. 参与

- 贡献指南：[`CONTRIBUTING.md`](CONTRIBUTING.md)（含硬性规则：不放二进制、不放个人数据、不写未实测结论）
- 提问题：用 Issue 模板（bug / feature）
- CI：`npm test` + `pack:check` + **二进制扫描** + **敏感信息扫描**（每次 PR 都会跑）
