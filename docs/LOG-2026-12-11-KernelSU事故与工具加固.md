# LOG 2026-12-11：KernelSU 分支切换事故与工具加固

> 一天之内：换 KSU 分支 → 模块把 `/data/adb` 搞坏 → 无 root → 清数据恢复 → 顺手把踩到的坑修进工具。
> 记录目的是**下次别再踩**。

## 1. 时间线（真实顺序）

| 时间 | 事件 |
|---|---|
| 上午 | 觉得 vivo 定制 KSU 的模块列表拉不下来，决定换官方 KernelSU / KSU Next |
| 09:2x | 用官方 `ksud`（Android 版）从原厂 29.10 打补丁，fastbootd 刷入 → 官方 KSU v3.3.1 启动，但管理器打不开/卡死 |
| 09:4x | 装 KSU Next 管理器 → 崩溃：`The main shell died during initialization` |
| 10:0x | 装 `meta-overlayfs` metamodule（创建 2 GB ext4 镜像）+ `ZygiskNext` |
| 10:1x | 开机极慢、KSU 管理器卡死；卸载模块后 `/data/adb` 状态已坏 |
| 10:2x–13:0x | 尝试 4 个 `init_boot` 镜像 + Shark 临时 root + exploit，均无法恢复持久 root |
| 13:0x | **recovery 清数据** → 刷回 vivo KSU 镜像 `b9f12fb3` → 装 vivo 管理器 → root 恢复 |
| 13:1x | 重新部署 4 个开机脚本，`doctor` 全绿 |

## 2. 根因清单

| # | 根因 | 后果 |
|---|---|---|
| 1 | `meta-overlayfs` 把模块迁进 2 GB ext4 镜像，卸载后镜像/挂载状态不一致 | `/data/adb` 损坏，`su` 起不来 |
| 2 | 官方 KSU v3.3.1 管理器与 vivo ROM 不兼容 | 管理器卡死；清数据后依旧 |
| 3 | vivo KSU 的 `su -c "cmd1; cmd2"` 内联多命令会掉进受限域 | `CapEff=0`、`iptables` 报 "must be root"、`chmod` 被拒 |
| 4 | 恢复出厂后应用 UID 重新分配（`com.vivo.devicereg` 10101 → 10103） | 写死 UID 的自检误报"规则 0" |
| 5 | dm-guard 单实例锁误把 `apply` 子命令也挡住 | 手动 apply 静默退出，规则不恢复 |
| 6 | vivo KSU 的模块仓库接口 `modules.kernelsu.org/modules.json` 已 404 | 仓库列表永远拉不下来，与本机网络无关 |

## 3. 代码变更（均已提交）

| 提交 | 内容 |
|---|---|
| `9d0c5d0` | `doctor` 新增「运营商 DM」行（SIM / DeviceReg / SystemHelper / 封禁规则）+ 单测 |
| `2f6c511` | `doctor --fix`：自动重启掉线的 keeper（dm-guard / ota-ban / power-unlock） |
| `b504cfa` | `91-vivo-dm-guard.sh` 加单实例锁；`--fix` 用 `setsid` 脱离 adb 会话 |
| `6d04711` | 新增 [`ROOT-切换KernelSU分支.md`](ROOT-切换KernelSU分支.md)：三分支对照、切换流程、4 个实测坑、回滚 |
| `d3a58b3` | `doctor` 动态取 UID；`Device.su()` 改为「脚本文件 + `su -c 'sh 脚本'`」；修 guard 锁误挡 apply |

## 4. 由此确立的纪律

1. **非必要不装模块**；必须装时先备份 `init_boot`，并记录装前/装后 `su -c id` 是否正常；
2. **root 下多命令一律写脚本文件**，不要内联 `su -c "a; b; c"`；
3. **UID 不要写死**，按包名动态解析；
4. **换 KSU 分支必须用同分支的 `ksud` 打补丁**（补丁确定性：同输入同哈希）；
5. 官方 KSU 在本机不可用（管理器卡死），**vivo KSU 是唯一稳定选择**；
6. 恢复顺序：`recovery 清数据` → 刷 vivo KSU 镜像 → 装 vivo 管理器 → 部署 `service.d`。

## 5. 验证快照

```
root      uid=0(root) context=u:r:ksu:s0（重启后仍在）
driver    ksud ivo-59-g72bdc5db (uapi 2)
guards    开机脚本 4/4 生效
carrier   CMCC 46007 · DeviceReg/SystemHelper 已卸载 · 规则 2
tests     42/42 通过
```

---

回滚镜像仍在 `firmware/`：

```
init_boot_2910_stock_de03cbe2.img        原厂
init_boot_2910_vivo_ksu_b9f12fb3.img     vivo KSU（当前使用）
init_boot_2910_ksu_official_v331.img     官方 v3.3.1（本机管理器卡死）
```
