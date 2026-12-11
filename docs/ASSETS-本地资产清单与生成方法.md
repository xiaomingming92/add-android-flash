# 本地资产：哪些不进仓库、怎么自己生成、怎么维护

本仓库**只放脚本与文档**。所有二进制资产（固件、分区镜像、APK、平台工具）都不入库，
原因见每行的"为什么"；但每一项都给出**可执行的生成方法与校验方式**。

> 原则：**能复现的放文档，不能复现的给脚本，需要授权的给链接。**

## 0. 关于来源（先说清楚）

本文档列出的下载地址**全部是公开渠道**：

| 来源 | 说明 |
|---|---|
| **vivo 官方 OTA CDN** | `sysuptxdl.vivo.com.cn`，官方分发、无鉴权直链，见 `docs/firmware-sha256.txt` 与 `docs/HANDBOOK-系统升级.md` §8 |
| **酷安（Coolapk）** | 图文/视频教程（帖子、`b23.tv` 视频），见 `docs/REFS-参考资料登记.md` |
| **GitHub** | 开源项目（KernelSU、NEBUMTK AGPL 基线、NebuSec PoC、AOSP/LineageOS update_engine 等） |
| **固件镜像站** | hello-firmware / solution-firmware（需注册），仅用于查 BSP 源码是否存在 |

本项目**没有做逆向工程**：不破解加密、不绕过签名或授权校验、不分发厂商二进制。
涉及"分析"的部分只有两类：① 读公开文档与开源代码；② 观察自有设备上的公开接口行为
（如 `perfserv_freq` 的写入语义）。拿不到的东西（例如 `op type 14` 的编码）我们如实写"解不开"，
没有伪装成已解决。

---

## 1. 总览

| 资产 | 在哪用 | 为什么不入库 | 怎么获得 |
|---|---|---|---|
| 固件全量包（19.11 / 28.36 / 29.10 / 30.20） | 本地升级 / 提取 | 单包 13–14 GB | 官方直链（见 `docs/HANDBOOK-系统升级.md`），sha256 见 `docs/firmware-sha256.txt` |
| 设备分区镜像（lk / boot / init_boot / vbmeta / misc） | `lk`、`install/restore` | 厂商二进制 + 含设备状态，且 130 MB 级 | `scripts/dump-assets.sh`（你自己 dump） |
| 修补过的 `lk` | `add-flash lk` | 厂商代码 + 第三方补丁，再分发属灰色 | 只有"自己设备上已经解锁并修补过"才有；无法凭空生成 |
| 原厂 `init_boot` | `upgrade` 的基线 | 厂商二进制、版本相关 | `scripts/dump-assets.sh` 从设备 dump；或 `add-flash perf`? 否 — 见 §3 |
| KSU 修补后的 `init_boot` | 刷 root | 含内核模块，体积 8 MB | `ksud boot-patch`（见 §3） |
| KernelSU 管理器 APK | 打补丁 / 授权 | 第三方 APK，许可不同 | 官方发布页 / vivo 定制版来源 |
| Shark / TimePod / 速琪 等 APK | 临时提权、OTA | 第三方 APK，且部分含敏感能力 | 各自官方渠道；仓库只记录用途与版本 |
| `preload.so`（CVE-2026-43074 payload） | 无 root 时取件 | 漏洞利用代码 | 按 CVE 编号自行检索；仓库不复述利用细节 |
| 平台工具 `adb` / `fastboot` | 全部命令 | 体积大、版本各异 | Android SDK Platform-Tools（Apache-2.0） |
| `/vendor/etc/powerscntbl*.xml` | 性能排查 | 厂商配置，可从设备直接读 | 直接 `adb pull /vendor/etc/powerscntbl_PD2509.xml` |
| `powerhal_cpu_ctrl.ko` | 逆向符号 | 厂商模块 | `adb pull /vendor/lib/modules/powerhal_cpu_ctrl.ko` |

---

## 2. 设备分区镜像：怎么 dump、怎么校验

### 2.1 一键 dump（推荐）

```bash
# 需要 root（KernelSU）；输出到 /sdcard/add-flash-assets/
adb push scripts/dump-assets.sh /data/local/tmp/
adb shell chmod 755 /data/local/tmp/dump-assets.sh
adb shell 'su -c sh /data/local/tmp/dump-assets.sh'
adb pull /sdcard/add-flash-assets ./assets
```

脚本会 dump 下列分区并生成 `manifest.json`（含大小与 sha256）：

```
lk_active  lk_a  lk_b
boot_active
init_boot_active  init_boot_a  init_boot_b
vbmeta_a  vbmeta_b
misc
```

### 2.2 手工等价命令

```bash
su -c 'dd if=/dev/block/by-name/lk_a        of=/sdcard/lk_a.img        bs=1M'
su -c 'dd if=/dev/block/by-name/init_boot_a of=/sdcard/init_boot_a.img bs=1M'
su -c 'sha256sum /dev/block/by-name/lk_a /sdcard/lk_a.img'
```

**判定标准**：`sha256sum` 的"设备分区"与"落盘文件"必须一致，
且文件必须是**块设备**（`[ -b /dev/block/by-name/lk_a ]`），否则拿到的可能是 0 字节。

### 2.3 已知参照哈希（本机实测，仅作对照，不作分发）

| 对象 | sha256 |
|---|---|
| 19.11 补丁 `lk`（两槽同值） | `748a4e10b57d8f6e49a0f0d6279d49ba53fd9d82bb3d6e20dfa4a8fd8b3638a1` |
| 29.10 原厂 `lk`（OTA 写入后） | `a920f5d26ece8e110cffa5abf263dfd7465fc1dc3651b957f633f885cdbc7075` |
| 29.10 原厂 `init_boot` | `de03cbe2ec3fa792c501eed196211b257ac3e46295585e6fd22fc57cde76cad5` |
| 29.10 KSU `init_boot`（vivo 分支） | `b9f12fb3c4bdad639b8b6da8cdab827b70a2aaa24572fb1b1c83a8047292cd59` |
| 29.10 KSU `init_boot`（官方 v3.3.1） | `85f0d311e88ff9cb6e141ccc4c54a396f58c400439f5e4574fc14692ef5836b3` |
| 29.10 KSU Next `init_boot`（v3.4.2） | `3f2ce1c9caf32883a5e64dd767c0d8ecf0761f788b7e2bc828460aa196907c39` |
| 19.11 原厂 `init_boot`（a 槽） | `6675f5c792ecc8453a33a554e88473b1e76c7ec9973b8d231dd34c8e0a278a3e` |
| 19.11 KSU `init_boot`（b 槽） | `4bbae6434154f93f4ecf0e72358549b8f8a84bf3ae262e578e0b58150a202076` |
| `misc`（升级前快照） | `ac645d195e73baafd4b0278376de395e0157722cd9b283dfdcd4415d3e814954` |

---

## 2.4 设备侧索引：冗余副本要能"自证"

取件时不只落一个 `lk_source.img`，还会在设备上写一份索引：

```
/data/local/tmp/add-flash-assets.json
```

内容（每条副本）：分区名 / 源槽 / 构建号 / sha256 / 大小 / 登记时间 / 用途。

查看：

```bash
add-flash assets
```

输出示例：

```
索引: /data/local/tmp/add-flash-assets.json
构建: PD2509B_A_16.0.29.10.W10   采集时活动槽: _a
分区  槽  sha256                     大小   文件                           登记时间
lk_a  _a  748a4e10b57d8f6e…8b3638a1  16 MB  /data/local/tmp/lk_source.img  2026-12-10 02:49:58

自救：dd if=<文件> of=/dev/block/by-name/<分区> bs=1M conv=fsync
```

**为什么需要索引**：没有索引的副本只能证明"有个文件"，证明不了"它是哪个分区的、哪个版本的"。
索引让副本可自证——出问题时看 `分区` 与 `sha256` 就知道该 `dd` 回哪里、以及写完是否一致。

> 副本**故意不自动清理**：它是设备侧的冗余，删了就等于没有退路。

---

## 3. 原厂 `init_boot`：从设备取，不从包解

vivo 全量包里的 payload 用私有 `op type 14` 编码，`brotli/zstd/deflate` 都解不开
（见 `docs/PERF-性能上限排查.md` §8 的反例），所以**不要指望从 zip 里解**。

正确路径：

```bash
# 1) 有 root 时直接 dump（最省事）
adb shell 'su -c dd if=/dev/block/by-name/init_boot_a of=/sdcard/init_boot_stock.img bs=1M'

# 2) 没有 root 时：临时提权后再 dump（29.10 基线）
#    具体步骤见 docs/RECORD-19.11-to-29.10-升级实录.md §3–§4

# 3) 打补丁（生成 KSU 版）
adb push init_boot_stock.img /data/local/tmp/
adb shell 'su -c "/data/local/tmp/ksud boot-patch -b /data/local/tmp/init_boot_stock.img -o /data/local/tmp/ksu_out"'
```

> `ksud` 可从 KSU 管理器的 `lib/arm64/libksud.so` 拷出（`docs/RECORD…` §4 有命令）。

---

## 4. 固件包：只记录来源与哈希

| 版本 | 大小 | 用途 |
|---|---|---|
| 19.11 全量 | 14,065,309,033 B | 基线（已从 19.11 升到 29.10） |
| 28.36 全量 | 14,187,423,243 B | 备用水平 |
| 29.10 全量 | 14,238,079,667 B | 本次升级目标 |
| 30.20 | 14,336,426,297 B | `dota`（增量），未使用 |

完整 sha256 见 [`firmware-sha256.txt`](firmware-sha256.txt)；下载渠道见
[`HANDBOOK-系统升级.md`](HANDBOOK-系统升级.md)。

**校验**：

```bash
sha256sum PD2509B_A_16.0.29.10.W10-update-full.zip
# 对照 firmware-sha256.txt
```

---

## 5. 维护：固件/系统升级之后

升级完系统后，下面这些会**全部失效**，需要重新采集：

```bash
# 1) 重 dump 分区
adb shell 'su -c sh /data/local/tmp/dump-assets.sh'
# 2) 更新本文 §2.3 的参照哈希表
# 3) 验证工具是否仍可用
add-flash status
add-flash verify
add-flash gate
```

如果 `perf` 相关节点在升级后消失或改名：

```bash
ls /proc | grep -i perf
cat /proc/powerhal_cpu_ctrl/perfserv_freq   # 期望 16 个数字
```

不存在时，`perf on` 会打印"node 不可写"；此时需要重新定位写入口（方法见
`docs/PERF-性能上限排查.md` §8）。

---

## 7. 一句话总结

**仓库给方法，本地存数据；数据不可复现的部分，脚本可复现其"校验值"。**
