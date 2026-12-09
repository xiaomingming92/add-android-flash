# 工具清单与开源项目地址登记

最后更新：2026-12-08

本项目用到的全部工具在这里登记：本地可执行文件在哪儿、哈希是多少、开源项目地址在哪。
凡是"闭源 / 未找到仓库"的，明确标注，不猜。

---

## 一、NEBUMTK · LK 修补功能记录（发行版二进制 + 开源基线）

### 上游仓库（公开，AGPL-3.0）

```
仓库    https://github.com/XingChenRS/nebumtk-nut-oss
许可    AGPL-3.0-only
语言    Python / PySide6
定位    MediaTek v6 bootloader unlock + 本地分区工具
基线    两个孤儿分支：baseline/1.1（v1.1.0，实际发货版）、main（v2.0.0，重构版）
```

> ⚠️ **许可证边界**：本项目是 MIT。我们只用它做**行为分析与静态检查**，
> **没有引用其任何代码**，也不会把它并入本仓库。AGPL 的代码不能进入 MIT 项目。

### 工具本体（发行版二进制）

```
路径   kit\06-nebumtk\NEBUMTK_UNLOCK_TOOLS.exe
大小   30.1 MB（整目录 120.3 MB，含 PySide6/Qt、platform-tools、workspace 日志）
sha256 959aa7b6bc34cce2d3ddc7e069de80fb5fdb95169b6a054cc29233ddaa0a1d39
来源   教程资源包（构建 2026-08-08）；作者 XingC / 雾月星辰（GitHub: XingChenRS）
性质   发行版二进制（PySide6 打包，vmp 保护；settings 可切"测试模式"）；源码见上方 AGPL 仓库
```

### 修补入口与参数

```
品牌功能 → Vivo LK 修补
  外部原始 LK        ← 原厂 lk.img（16,777,216 B，必须是同版本备份）
  外部 patched LK    ← 输出路径（命名建议 lk_xingc_<版本>.img）
  目标机型           vivo X300 Pro (PD2502)   ← X300(PD2509) 用测试模式跨机型
  两个按钮           "检测外部 LK" / "检测并修补"
```

### 工具日志里的固定动作（每次相同）

```
[OK] structure:parse: lk, bl2_ext, aee, lk_main_dtb, lk_dtbo
[OK] patch:xingc-rename-veify-command: original->patched
[OK] patch:xingc-rename-veify-log-marker: original->patched
[OK] patch:xingc-replace-hedgehog-public-key: original->patched
[OK] structure:diff: only xingc sites changed in lk payload
[OK] cert:lk-override: 1124/1124
[OK] size:output: fits input image; file=… used=… zero_tail=… cert2_growth=90
[OK] patch:hedgehog-sha256: dba9abb34eadb1c3
```

含义：把 LK 里的 fastboot 命令/日志标记改成 `xingc` 认得的名字，换掉 vivo 的
"hedgehog" 校验公钥，再把 cert2 从 1034 扩成 1124（+90），然后让证书之后的
所有内容整体后移 96 字节（+90 证书增长 + 6 字节对齐）。

### 19.11 实测结构指纹（用 `scripts\pd2509-lk-verify.ps1` 独立复算）

```
原厂 lk  aeaf7699dcefe7567ba276185c457bb5cdc118e10fa471a7243c2e69426de274
补丁 lk  748a4e10b57d8f6e49a0f0d6279d49ba53fd9d82bb3d6e20dfa4a8fd8b3638a1

used            6,462,938 → 6,463,034   (growth +96)
payload end     0x629dda
insertion       0x1b168a
cert2 start     0x1b1280  (1034 B，整体后移 90，内容原样)
suffix          插入点之后内容整体 +96 后逐字节一致
payload edits   5 runs / 526 bytes
  0x10e4d4..0x10e4d8   5 B     ← 命令名重命名
  0x111e19..0x111e1d   5 B     ← 日志标记重命名
  0x1a8a94..0x1a8adb  72 B     ← hedgehog 公钥替换（段 1）
  0x1a8add..0x1a8c97 443 B     ← hedgehog 公钥替换（段 2）
  0x1b1084..0x1b1084   1 B     ← 单字节开关
```

> 不同 build 的绝对偏移会变（30.30 上是 0x10…/0x1acaec 一带），但**形态恒定**：
> 5 段 / 526 字节 / +96 / cert2 +90。所以校验只需看这四项，不必比绝对偏移。

### 校验方法（不依赖闭源工具）

```sh
powershell -ExecutionPolicy Bypass -File scripts\pd2509-lk-verify.ps1 ^
  -Orig  kit\01-stock\lk_stock_aeaf7699.img ^
  -Patched kit\02-custom\lk_xingc_748a4e10.img
```

输出应满足：`5 runs / 526 bytes`、`growth +96`、`cert2 preserved=YES`、`suffix identical=YES`。

### 使用注意

1. **输入必须是同一版本的原厂 LK**，跨版本必崩（19.11 补丁放到 30.30 上起不来，反之亦然）。
2. 补丁产物要和"双槽同步"用的文件**是同一个哈希**，否则两槽 LK 不一致。
3. 修补后**先验证 4 项指纹**再上机，不要只看工具说"成功"。
4. 该工具**只是包装**：解锁能力来自公开的 Vivo LK 漏洞点，补丁逻辑可被独立复现（见上表）。

---

## 二、本地工具（可执行 / 闭源）

| 工具 | 位置 | 版本/哈希 | 用途 | 开源 |
|---|---|---|---|---|
| NEBUMTK 工具箱 | `kit\06-nebumtk\NEBUMTK_UNLOCK_TOOLS.exe` | sha256 `959aa7b6…` | LK 修补、写入对槽、Xingc 解锁、双槽同步 | ❌ 闭源 |
| Shark | `kit\05-apks\root-tools\Shark-v2.5-…31d551a1.apk` | sha256 `31d551a1…` | 按内核精确匹配的临时 root | ✅ 见下 |
| TimerRoot-Next | `C:\Users\Lenovo\vivo\TimerRoot-Next-v1.0.0.apk` | sha256 `928da573…` | CVE-2026-98260 一键临时 root | ✅ 见下 |
| 速琪工具箱 | `kit\05-apks\utils\速琪工具箱-v1.0.apk` | md5 `cc3749ec…` | **19.11 临时提权**（免解锁 BL，多方案） | ❓ 用户称开源，仓库待补 |
| MT+Manager | `kit\05-apks\utils\MT+Manager_2.26.8_APKPure.apk` | sha256 `c770a7d2…` | MTK 分区/固件管理 | ❌ 闭源商业 |
| vivo 降级工具 | `kit\05-apks\utils\vivo降级工具_dg_app-v1.0.apk` | sha256 `ea8c4c29…` | 官方降级（需 ADB） | ❌ 闭源 |
| 柚坛工具箱 | `C:\Users\Lenovo\vivo\X300获取临时root教程及工具\` | — | 教程里的 ADB 前端（UotanToolbox 3.7.1） | ❌ 闭源 |
| platform-tools | `kit\06-nebumtk\platform-tools\` | adb `705ddc21…`、fastboot `377ff87e…` | ADB/fastboot | ✅ AOSP |

---

## 三、开源项目地址登记

### 3.1 与本机解锁直接相关

| 项目 | 地址 | 用途 |
|---|---|---|
| **nebumtk-nut-oss** | https://github.com/XingChenRS/nebumtk-nut-oss | NEBUMTK 的开源参考实现（`flows/stages.py` 写对槽逻辑、`lk/xingc_service.py` 解锁流程、`lk/xingc/fastboot.py` 的 `download:`/`xingc unlock` 协议） |
| **CyberMeowfia** | https://github.com/NebuSec/CyberMeowfia （本地克隆来源 https://github.com/XingChenRS/CyberMeowfia） | NebuSec 安全研究仓库；`security-research/Ndays/Android-CVE-2026-43074/` 是 `cathash_su` 一族的 Android 版 PoC（Makefile 需 NDK r29） |
| **CyberMeowfiaNS** | https://github.com/XingChenRS/CyberMeowfiaNS | 同作者的漏洞研究合集 |
| **SakiSU** | https://github.com/XingChenRS/SakiSU | vivo 友好的 KSU 分支（vendor_boot rmvr 路线） |
| **Shark-Releases** | https://github.com/Yunnijian/Shark-Releases | Shark 发布页（按内核哈希匹配的临时 root，含 `libk61258.so` 等 runner） |
| **TimerRoot-Next** | https://github.com/laobinggunzhao-lab/TimerRoot-Next | CVE-2026-98260（POSIX timer UAF）一键 root，APK 直接可用 |
| **CVE-2026-43074 PoC** | https://github.com/ngtuonghung/CVE-2026-43074 | 上述 `preload.so` 的**通用 PoC 源码**（x86_64 + Ubuntu 内核复现环境，`compile.sh` 一行 gcc） |
| **badepoll-selinux-disabler** | https://github.com/PeronGH/badepoll-selinux-disabler | CVE-2026-43074 的 SELinux 关闭实现（Linux 6.6/6.12） |

### 3.2 Root 管理器 / 基础设施

| 项目 | 地址 | 说明 |
|---|---|---|
| KernelSU（官方） | https://github.com/tiann/KernelSU | 通用版 v3.3.1；**在 vivo 上不加载**（已实测） |
| KernelSU-Next | https://github.com/KernelSU-Next/KernelSU-Next | 备选分支（`apk\KernelSU-Next_v3.3.0.zip`） |
| SakiSU | https://github.com/XingChenRS/SakiSU | 见上 |
| Shizuku | https://github.com/RikkaApps/Shizuku | Shark 运行所需的 shell 环境（v13.6.0 起可直接执行 `libshizuku.so`） |
| platform-tools | https://github.com/aosp-mirror/platform_system_core （发布包见 Android developer 站） | adb / fastboot |
| payload-dumper-go | https://github.com/ssut/payload-dumper-go | 从全量包 `payload.bin` 解出 `lk`/`boot`/`init_boot`（升级流程用，见 HANDBOOK） |

---

## 四、明确"没有开源地址"的东西

| 东西 | 状态 |
|---|---|
| NEBUMTK 工具箱本体 | 闭源；但同作者开源了参考实现 `nebumtk-nut-oss` |
| 酷安 `preload.so` | 无源码发布；但对应 PoC 源码在 `CVE-2026-43074` / `CyberMeowfia` |
| vivo 定制 KernelSU（`me.inkdye.vivoksu`） | 教程资源包内分发，未找到公开仓库；SakiSU 是同路线开源替代 |
| 速琪工具箱 | 用户称开源；GitHub 搜 `mooneclipse` 未命中，**待用户提供地址** |
| MT+Manager / 柚坛工具箱 | 闭源 |

---

## 五、待办

- [ ] 补上速琪工具箱的开源仓库地址（用户提供）
- [ ] 若要做"版本无关"的 LK 补丁，可对照 `nebumtk-nut-oss` 的 `lk/` 目录自行实现（需先确认其许可）
- [ ] 每次升级新固件后，用第二节的指纹校验表补一行版本记录（见 `docs\HANDBOOK-系统升级.md` 第七节）
