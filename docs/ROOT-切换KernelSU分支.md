# ROOT：切换 KernelSU 分支（官方 / Next / vivo 定制）

同一个 `init_boot` 里装着 **LKM 驱动 + 用户态 `ksud`**，换分支只换这两样，
`/data/adb/modules` 是共用的。**管理器与驱动必须同分支、同版本**，否则会出现
"能 root 但管理器打不开"的状态。

## 0. 先认清三个分支

| 分支 | 管理器包名 | 驱动特征 | 适用 |
|---|---|---|---|
| 官方 KernelSU（tiann） | `me.weishu.kernelsu` | `ksud 3.3.1 (uapi: 5)` | 想要"标准"体验、跟进稳定 |
| KernelSU Next（社区 fork） | `com.rifsxd.ksunext` | `ksud 3.4.2 (uapi: 5)`，带 SUSFS/KPM | 需要反检测、内核模块热插拔 |
| vivo 定制 | `me.inkdye.vivoksu` | `ksud ivo-59-g72bdc5db (uapi: 2)` | 本机原厂 root（已淘汰） |

**判据**：`su -c '/data/adb/ksud -V'`。版本串就代表当前驱动属于哪个分支。

## 1. 切换流程（以 29.10 + vivo → 官方 v3.3.1 为例）

前置：`init_boot` 原厂镜像在手（本机为 `de03cbe2…`），BL 已解锁。

```bash
# 1) 取目标分支的 ksud（官方 release 里有 Android 版）
#    https://github.com/tiann/KernelSU/releases  → ksud-aarch64-linux-android
adb push ksud-aarch64-linux-android /data/local/tmp/ksud_official
adb shell 'su -c "chmod 755 /data/local/tmp/ksud_official"'

# 2) 用【原厂】init_boot 打补丁（不要用已打过补丁的镜像二次打）
adb push init_boot_2910_stock_de03cbe2.img /data/local/tmp/stock.img
adb shell 'su -c "/data/local/tmp/ksud_official boot-patch \
  -b /data/local/tmp/stock.img -o /data/local/tmp --out-name ksu_official.img"'
#   期望日志：KMI: android16-6.12 / Adding KernelSU LKM / Done!

# 3) 校验产物（大小必须是 8,388,608 B）
adb shell 'su -c "sha256sum /data/local/tmp/ksu_official.img"'
#   29.10 + 官方 v3.3.1 → 85f0d311…（本机实测，见 ASSETS §2.3）

# 4) 备份当前可用的 init_boot，再写回（写活动槽）
adb shell 'su -c "dd if=/data/local/tmp/ksu_official.img of=/dev/block/by-name/init_boot_a bs=1M conv=fsync; sync"'
adb shell 'su -c "sha256sum /dev/block/by-name/init_boot_a"'   # 必须等于第 3 步

# 5) 重启 → 安装同版本管理器 APK → 首次启动会部署 /data/adb/ksud
```

## 2. 四个已实测的坑

| 坑 | 现象 | 正确做法 |
|---|---|---|
| 用 Windows 版 `ksud` 打 `init_boot` | `Patch Error: no kernel found in boot image` | 官方 Windows 版不支持 `--partition init_boot`；改用 **Android 版 ksud** 在设备上打 |
| `-o` 传文件路径 | `write out new boot failed: No such file or directory` | `-o` 是**目录**，文件名用 `--out-name` 指定 |
| 在已打补丁的镜像上二次打补丁 | 能生成镜像但开机异常 | 永远从**原厂** `init_boot` 重打；补丁是确定性的（同输入同哈希） |
| 管理器与驱动不同分支/版本 | KSU Next 管理器报 `The main shell died during initialization` 直接崩 | 卸载不匹配的管理器；只留与驱动同版本的那个 |

> 本机实测：KSU Next 3.4.2 驱动能正常 root（`ksud 3.4.2 uapi 5`、模块命令可用），
> 但其管理器在 vivo ROM 上必崩；换成官方 v3.3.1 后管理器正常。

## 3. 回滚（任意时刻）

```bash
# 回到原厂（无 root，但一定能开机）
adb push init_boot_2910_stock_de03cbe2.img /data/local/tmp/stock.img
adb shell 'su -c "dd if=/data/local/tmp/stock.img of=/dev/block/by-name/init_boot_a bs=1M conv=fsync; sync"'
adb reboot

# 回到 vivo 定制 root（本机曾经可用的状态）
adb push init_boot_2910_vivo_ksu_b9f12fb3.img /data/local/tmp/vivo.img
adb shell 'su -c "dd if=/data/local/tmp/vivo.img of=/dev/block/by-name/init_boot_a bs=1M conv=fsync; sync"'
adb reboot
```

**开机循环时**（adb 不可用）：长按「电源 + 音量下」进 bootloader，然后

```bash
fastboot devices
fastboot flash init_boot_a init_boot_2910_stock_de03cbe2.img
fastboot reboot
```

## 4. 分支切换后的清理

| 对象 | 处理 |
|---|---|
| 旧分支管理器 APK | `pm uninstall <包名>`（否则会和新管理器抢"当前管理器"身份） |
| 旧分支日志 | vivo 版会把 `dmesg`/`logcat`/`sulog` 写进 `/data/adb/ksu/log/`，实测堆到 **514 MB**，可整目录清空 |
| `/data/adb/ksu/sulogd.lock` | 旧守护的锁文件，可删 |
| `/data/adb/modules` | **不要删**：模块是跨分支共用的 |
| `/data/adb/service.d/` | **不要删**：与本 fork 无关的自定义开机脚本（通知压制/更新阻断/性能分带等） |

## 5. 本机实测记录（2026-12-11）

| 状态 | `init_boot_a` | 驱动 |
|---|---|---|
| 29.10 原厂 | `de03cbe2…de76cad5` | 无 |
| 29.10 + vivo KSU | `b9f12fb3…8b3638a1` | `ivo-59-g72bdc5db (uapi 2)` |
| 29.10 + KSU Next 3.4.2 | `3f2ce1c9…196907c39` | `3.4.2 (uapi 5)` |
| 29.10 + 官方 v3.3.1 | `85f0d311…ef5836b3` | `3.3.1 (uapi 5)` |

回滚镜像同时保留在：

```
/sdcard/Download/init_boot_2910_stock_de03cbe2.img
/sdcard/Download/init_boot_2910_vivo_ksu_b9f12fb3.img
```

PC 侧对应 `firmware/` 目录（见 ASSETS §2.3）。
