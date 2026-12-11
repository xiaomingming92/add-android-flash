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

## 6. 恢复出厂之后必须重新核对的两件事（2026-12-11 实测）

### 6.1 运营商 DM 的 UID 会变

恢复出厂后应用 UID 重新分配：`com.vivo.devicereg` 从 **10101 变成 10103**。
任何「把 UID 写死」的脚本/自检都会误报「规则 0」。

- `91-vivo-dm-guard.sh` 是**动态取 UID**（`pm list packages -U -u` + `uid_of`），不受影响；
- `add-flash doctor` 已改为按包名动态取 UID 再数规则，不再硬编码。

### 6.2 vivo KSU 的 `su -c` 对「内联多命令」会掉权限

实测：`su -c "cp ...; chmod ...; sh ..."` 这种内联串会以 **uid=2000 受限域**执行
（`CapEff=0`，iptables 报 `Permission denied (you must be root)`）；
而 `su -c "sh /data/local/tmp/xxx.sh"`（脚本文件方式）稳定拿到 **uid=0 + 全 caps**。

因此 `add-flash` 的 `Device.su()` 已改为「先把命令写成脚本推到 `/data/local/tmp`，
再 `su -c 'sh 脚本'`」，避免这个坑。

### 6.3 由此得到的操作纪律

| 场景 | 做法 |
|---|---|
| 需要在 root 下跑多条命令 | 先写成脚本文件，再 `su -c "sh 脚本"` |
| 部署 `service.d` 脚本 | 同上；不要内联 `cp; chmod` |
| 自检规则数 | 按包名动态取 UID，不要写死 |
| 模块（meta-overlayfs / ZygiskNext） | **本次事故的源头**，非必要不装；装了务必先备份 `init_boot` |

## 7. meta 模块：vivo KSU 可用，推荐 magic_mount_rs（2026-12-11 实测）

先纠正一个误解：**vivo 的 KSU 不是"不能装 meta 模块"**。它的 `ksud` 二进制里有完整的
metamodule 实现（`userspace/ksud/src/metamodule.rs`、`/data/adb/metamodule/`、
"Creating metamodule symlink" 等字符串），uapi 2 不影响该能力。

### 7.1 为什么上次会坏

上次装的是 **`meta-overlayfs`**：它把模块搬进一个 **2 GB ext4 镜像**再 overlayfs 挂载。
出问题后我们只删了模块目录，**没删 `/data/adb/metamodule` 符号链接**，
KSU 每次开机都去找一个不存在的 metamodule，导致 `su` 起不来。

### 7.2 这次实测可用的方案

`magic_mount_rs`（Magic Mount，bind mount，**不建镜像**）v4.2.0：

```bash
# 下载（arm64）
magic_mount_rs-4.2.0-980-arm64.zip   # 1,691,730 B
sha256 c993fdf40a47a902e70600ed6f1c2902ef382d71c8b165c6197857d1a6dec074

# 安装
su -c "/data/adb/ksu/bin/ksud module install /data/local/tmp/magic_mount_rs.zip"
#  -> metamodule: "1"，/data/adb/metamodule -> /data/adb/modules/magic_mount_rs
#  -> 重启后：boot_completed 约 50s，su 正常
```

### 7.3 回滚（出问题就照这个来）

```bash
rm -rf /data/adb/modules/magic_mount_rs
rm -f  /data/adb/metamodule          # 关键：链接必须一起删
reboot
```

### 7.4 纪律

1. 装 meta 模块前先确认 `su -c id` 正常、`init_boot` 镜像有备份；
2. 一次只加一个模块，重启验证后再加下一个；
3. **不要再装 `meta-overlayfs`**（ext4 镜像方案在本机出过事）；
4. 卸载 meta 模块必须同时删 `/data/adb/metamodule` 链接。

### 7.5 模块安装是「两段式」：先 staging，重启才生效

`ksud module install` 之后，`/data/adb/modules/<id>/` 里**只有 `module.prop`**，
真正的文件在 **`/data/adb/modules_update/<id>/`**；重启时 KSU 才把它合并进 `modules/` 并交给 metamodule 挂载。

> 这解释了"装完看不到 `system/` 目录"的现象——不是安装失败，是还没重启。

### 7.6 magic_mount_rs 能覆盖 `/system/media`（实测）

`/system/media` 是 `/product/media` 的软链，理论上要 Hybrid Mount 才能盖过去；
**实测 magic_mount_rs v4.2.0 可以**：

```
原神开机动画模块（genshin_bootanim 1.0.3）
  装前  /system/media/bootanimation.zip  125,202 B（原厂）
  装后  /system/media/bootanimation.zip  9,609,802 B（模块文件）
  ksud module list  →  "mount files/symbol 1"   ← 挂载计数从 0 变 1
  重启耗时 ~50s（正常）
```

排查"模块没生效"时的三个判据：

| 判据 | 期望 |
|---|---|
| `/data/adb/modules/<id>/` 下文件是否齐全 | 重启后应有 `system/`、`webroot/` 等 |
| `ksud module list` 的 `mount files/symbol N` | `N > 0` 表示 metamodule 真的挂了东西 |
| 目标路径的大小/哈希 | 应等于模块里的文件，而不是原厂文件 |

### 7.7 WebUI 模块在 vivo 分支上不可用

KSU 3.x 的 WebUI（`webroot/index.html`）需要新版管理器；
vivo 分支（uapi 2）安装时会把 `webroot/` 丢掉、`web` 字段为 `false`，
所以 `genshin_launch` 这类"点开弹页面"的模块**装了也没入口**，属无害空模块。

