# vivo X300（PD2509）解锁 + Root 项目总结

日期：2026-12-08
设备：vivo V2509A / PD2509 / MT6993
最终固件：**PD2509B_A_16.0.19.11.W10**（安全补丁 2025-09-01）
最终结果：**已解锁 BL + 已 root（KernelSU vivo 定制版）**

---

## 1. 最终状态（2026-12-08 19:10 实测）

```
build                       PD2509B_A_16.0.19.11.W10
slot                        _b（活动）
ro.boot.flash.locked        0            ← 已解锁
ro.boot.verifiedbootstate   orange
lk_a = lk_b                 748a4e10…38a1   （两槽均为补丁 LK）
boot/vbmeta/vendor_boot/dtbo 两槽一致
init_boot_a                 6675f5c7…c293cf1 （对槽：原厂，干净保底槽）
init_boot_b                 4bbae643…0a202076 （活动槽：vivo-KSU 修补版）
su -c id                    uid=0(root) … context=u:r:ksu:s0
root 管理器                  me.inkdye.vivoksu（vivo 定制 KernelSU）
```

> **`init_boot` 两槽不同是故意的**：`_b` 带 root 干活，`_a` 保持原厂作为"KSU 出问题时的干净退路"。
> 不要为了对称去刷 `_a` 的 init_boot。

## 2. 目录说明

```
add-flash\
├─ README.md            ← 本文件：项目总结、结果、依赖清单、坑
├─ kit\                 ← 成品套件（镜像/备份/payload/APK/工具本体 全在里面）
│   ├─ README.md        ← 操作手册：9 步复现流程 + 哈希表
│   ├─ 06-nebumtk\      ← ★NEBUMTK 工具本体（含 platform-tools 与全部会话日志）
│   │   └─ NEBUMTK_UNLOCK_TOOLS.exe   sha256 959aa7b6…
│   └─ 05-apks\         ← managers / root-tools / utils / payload
├─ docs\
│   ├─ README-NEBUMTK-解锁记录与最佳实践.md   ← 全过程复盘（十节，含失败史）
│   ├─ INCIDENTS-事故登记.md                  ← ★四次事故/告警档案（变砖/数据损坏/占槽/官方性告警）
│   ├─ HANDBOOK-系统升级.md                   ← 已解锁设备怎么安全升级系统
│   ├─ TOOLS-工具与开源项目清单.md            ← ★LK 修补功能记录 + 全部开源地址
│   └─ PROJECT-SUMMARY.md                     ← 本文件的副本
└─ scripts\
    ├─ pd2509-recon.ps1      只读侦察（机型/构建/槽位/权限/分区哈希比对）
    ├─ pd2509-backup.ps1     9 分区备份（需临时 root，输出 manifest.json）
    └─ pd2509-lk-verify.ps1  ★LK 补丁独立校验（复算 5 段/526B/+96/cert2+90）
```

## 3. 依赖文件清单（kit\ 内）

| 文件 | 大小 | sha256 | 用途 |
|---|---|---|---|
| `01-stock\lk_stock_aeaf7699.img` | 16 MB | `aeaf7699…6de274` | 原厂 LK，回滚用 |
| `01-stock\init_boot_stock_6675f5c7.img` | 8 MB | `6675f5c7…293cf1` | 原厂 init_boot，修补源 |
| `01-stock\misc_stock_2cee7538.img` | 512 KB | `2cee7538…6ee47e` | misc 原厂快照 |
| `02-custom\lk_xingc_748a4e10.img` | 16 MB | `748a4e10…3638a1` | **补丁 LK（双槽同步用）** |
| `02-custom\init_boot_ksu_vivo.img` | 8 MB | `4bbae643…202076` | **KSU 修补 init_boot（刷活动槽）** |
| `03-bcb\a_to_b_bootloader.img` | 4 KB | `fe87bba9…c33634` | 槽位切换 a→b |
| `03-bcb\b_to_a_bootloader.img` | 4 KB | `e7f031d7…d0cd2702` | 槽位切换 b→a |
| `04-backup-184207\` | 256 MB | 见 `manifest.json` | 9 分区备份（两槽同版本时） |
| `05-apks\KernelSU-vivo-59.APK` | 8.7 MB | — | **root 必需的管理器**（me.inkdye.vivoksu） |
| `05-apks\managers\KernelSU_v3.3.1.apk` | 13 MB | `b4a059ac…` | 通用版（不加载，留作对照） |
| `05-apks\managers\SakiSU_v4.3.0.apk` | 8.1 MB | `269f43a4…` | 备选管理器（vendor_boot rmvr 路线） |
| `05-apks\root-tools\Shark-v2.5-…31d551a1.apk` | 23.7 MB | `31d551a1…` | 按内核精确匹配的临时 root |
| `05-apks\utils\速琪工具箱-v1.0.apk` | 97.4 MB | md5 `cc3749ec…daaf964` | **19.11 临时提权工具**（免解锁 BL） |
| `05-apks\payload\preload_x300_2f55ad9c.so` | 354 KB | `2f55ad9c…0405fc` | CVE-2026-43074 临时提权 payload |
| `05-apks\payload\X300临时root教程.txt` | 1.5 KB | — | payload 官方教程原文 |

大文件（固件包，三个都已复制到 `firmware\`，官方直链见 `HANDBOOK-系统升级.md` 第八节）：

| 版本 | 文件 | 大小 | 官方直链 |
|---|---|---|---|
| 16.0.19.11（当前基线） | `PD2509B_A_16.0.19.11.W10-update-full.zip` | 14,065,309,033 B | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/2025102507490279bca7e8bbe9655549717ea03d2a02b4.zip |
| 16.0.29.10（升级目标） | `PD2509B_A_16.0.29.10.W10-update-full.zip` | 14,238,079,667 B | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/202607242127205ad35518e5c50507d7a77c8c34fa97d5.zip |
| 16.0.28.36（另一 OS6 full 包，已解析） | `PD2509_A_16.0.28.36.W10-update-full.zip` | 14,187,423,243 B | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/20260710021750f8f49ab0f0fb659c1bfa678474e94b17.zip |
| 16.0.30.20 | `PD2509B_A_16.0.30.20.W10-update-full.zip` | 14,336,426,297 B | 暂无（metadata 为 `dota` 增量包） |

未复制：`NEBUMTK-static-inspection-20261118\`（解锁工具本体 + 全部会话日志，留在 `C:\Users\Lenovo\vivo\`）

## 4. 一句话流程

1. 固件刷到 19.11，**两槽同版本**
2. **用速琪工具箱 v1.0 拿临时 root**（免解锁 BL，一键提权）
3. 备份 9 分区
4. 用 **19.11 补丁 LK** 写对槽 + 对应方向 misc
5. 重启 → fastbootd → bootloader → **Xingc Unlock**
6. **立刻双槽同步**：补丁 LK 刷两槽 + `set_active` 回原槽
7. 重启若干次 → 弹「清除全部数据」→ 清 → 进系统
8. 用 **vivo 定制 KSU** 修补 init_boot → fastbootd 刷入 → `su -c id` 验证

详细命令与判据见 `kit\README.md`；失败史与原理见 `docs\README-NEBUMTK-解锁记录与最佳实践.md`。

## 5. 五个关键教训

1. **解锁后绝不能把原厂 LK 刷回双槽**——"已解锁 + 原厂 LK"是变砖组合（上次就是这么废的）。
2. **双槽同步必须用补丁 LK**，且必须在 Xingc 之后的**同一次开机**内完成（写授权不跨重启）。
3. **两个槽必须同版本**；混版本（19.11 + 30.15/30.30）会让"该用哪份 LK"变成陷阱，而且混槽的补丁 LK 可能起不来。
4. **bootloader 拒绝写时用 fastbootd**：`Writing ... FAILED (remote: 'unknown reason')` → `adb reboot fastboot` 后重刷即可。
5. **root 必须用 vivo 定制 KSU**：通用 KernelSU v3.3.1 能刷进去但开机不加载（`KsuService disconnected`）。

## 6. 不要做的事

- **不要随手 OTA 升级**：升级会往非活动槽写原厂 LK，等于主动制造"变砖组合"。要升级必须先准备目标版本的补丁 LK，再走一遍第 4 步（写对槽）→ 双槽同步。
- 不要用"还原双槽原 LK"功能去替代双槽同步。
- 不要手动 dd misc 的 4 KB 片段以外的内容（工具写的是完整 bootloader_control，手改会破坏槽位标记）。

## 7. 出处与素材

| 素材 | 出处 |
|---|---|
| NEBUMTK 解锁工具（闭源） | 教程资源包 `NEBUMTK_UNLOCK_TOOLS.exe`（2026-08-08 构建） |
| 开源源码（参考实现） | https://github.com/XingChenRS/nebumtk-nut-oss |
| CVE-2026-43074 payload（preload.so） | 酷安 @弹面面《VIVO X300临时root教程》资源包 |
| 同类 PoC 源码 | https://github.com/NebuSec/CyberMeowfia/tree/main/security-research/Ndays/Android-CVE-2026-43074 |
| vivo 定制 KernelSU | 教程资源包 `专属vivo修改KernelSU\KernelSU-vivo-59-g72bdc5db.APK` |
| Shark（临时 root，按内核匹配） | https://github.com/Yunnijian/Shark-Releases |
| TimerRoot-Next（CVE-2026-98260） | https://github.com/laobinggunzhao-lab/TimerRoot-Next |
| **速琪工具箱 v1.0（本机 19.11 提权工具）** | 包名 `com.mooneclipse.assistant`，MD5 `cc3749ecdf839f4616cd29566daaf964`；内置多套方案（速琪临时 Root / 手雷 / GhostLock / DirtyFrag），自动匹配后对接 KernelSU；免解锁 BL，附带降级工具。**开源仓库地址待补**（用户称开源，GitHub 搜 `mooneclipse` 未命中） |

**重要发现**：NEBUMTK wrapper 输出的 `NBCH1:pd2502_mt6993_full_2f55ad9c:…` 里的 `2f55ad9c` 正是公开 `preload.so` 的 sha256 前缀——闭源工具加密内嵌的提权 payload 就是这个公开文件，只是套了 memfd 壳（所以被 SELinux 拦），而直接执行 `/data/local/tmp/preload.so` 走 `shell_data_file` 策略，可以跑。
