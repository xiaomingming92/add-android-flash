# 升级保 root 的底层原理（为什么"重启前搬 lk + 装对槽 init_boot"能成立）

日期：2026-12-09
适用：PD2509 / MT6993 / A/B + fastbootd / 已解锁 + KSU
来源：项目实测（INC-001/INC-003、kit 流程）+ 酷安 X300 机油口述流程 + CSDN OS6→OS7 教程

---

## 0. 一句话

**LK 是引导链的根，它一变就丢解锁；所以"升级"的本质不是换 LK，而是"换系统 + 把根搬过去"。**
搬根的窗口只有一处：**OTA 已写进对槽、但还没重启的那一刻**（旧系统还在跑、root 还在）。

---

## 1. 引导链与各分区的职责

```
preloader  →  LK (little kernel / bootloader)  →  boot.img (kernel)  →  init  →  Android
                    │                                    ↑
                    └──── vendor_boot (vendor ramdisk / dtb / 模块)     init_boot (GKI ramdisk, KSU 挂这里)
```

| 分区 | 谁的代码 | 职责 | 与 Android 版本的耦合 |
|---|---|---|---|
| `preloader` | 厂商/SoC | 最早期 DDR/PMIC 初始化，加载 LK | 低（跟 SoC 走） |
| **`lk`** | 厂商 | 读 `misc` 的 BCB 决定启动哪个槽、加载并校验 `boot`、跳转；**vivo 的解锁/写授权就在它这一层** | **中**：引导协议、AVB 校验链、SoC 初始化表 |
| `boot` | 内核 | kernel + generic ramdisk | 高 |
| `vendor_boot` | 内核/厂商 | vendor ramdisk、dtb/dtb_overlay、厂商内核模块 | 高 |
| `init_boot` | GKI 通用 ramdisk | 只放通用 ramdisk；**KernelSU 的 LKM 就挂这里** | **低** |
| `system/vendor/product…` | 系统 | Android 用户态 | 极高 |

关键点：**LK 并不认识 system 分区，也不管 Android 版本号。** 它只做三件事：选槽、把 `boot` 拉起来、校验。
所以"旧 LK 能不能带新系统"这个问题，其实等价于"**新 `boot`/`vendor_boot` 是否还在旧 LK 认识的约定里**"。

---

## 2. 为什么"小版本"只要搬 lk，"OS 大版本"还要修 vendor_boot

LK 与下游的耦合面只有四个：

1. `boot`/`vendor_boot` 的 **header 格式与校验类型**（AVB / vbmeta 描述符）；
2. **AVB 公钥链 / vbmeta 结构**（解锁后虽然不强制验签，但仍要解析）；
3. 传给内核的 **cmdline / dtb 约定**；
4. SoC 相关的 DDR/PMIC 表（只在换平台时变）。

- **小版本**（同 OS 大版本、同 SoC、同 AVB 配置）：这四个都不变 ⇒ 旧补丁 LK **能**加载新的 `boot`/`vendor_boot` ⇒ 只要把 lk 搬到对槽就能开机。这就是酷安那套流程成立的原因，也是我们 19.11→29.10（同为 OriginOS 6 / SDK 36）最可能的情况。
- **OS 大版本**（OS6→OS7）：vivo 改了 LK 的校验路径，且新 `vendor_boot` 与旧 LK 的约定变了 ⇒ **花屏 / 循环重启**。
  所以 CSDN 那个工具要做的是"**提取并修补对槽 `vendor_boot`**，修复对旧 lk 的兼容性 + 移除 vivo 反 root"——
  注意它**改的是下游，不是 LK**。这反过来印证了第 1 节的判断：**根不能动，动的是根的下一环**。

> 推论：判断"某次升级要不要修 vendor_boot"，看的是**跨不跨 OS 大版本 / 有没有换内核线**，
> 而不是看版本号大小。19.11（6.12.23）→ 29.10 同 OS6，但内核可能换线 → 这是唯一的变数。

---

## 3. 为什么"系统更新"能把系统写进对槽，却保不住 LK

1. OTA 的 `payload` 里**包含 `lk` 和 `preloader_raw`**（我们验过：29.10 的 payload 有 40 个分区，`lk` 6,574,080 B）。
2. `update_engine` 的语义是"**把整套镜像写进非活动槽，再切槽**"——它不区分"引导链"和"系统"，一视同仁。
3. 于是对槽的 `lk` 被换成**官方 LK**。而"已解锁 + 官方 LK"是 vivo bootloader 认为自相矛盾的状态：
   既不再加载补丁 LK 的引导链，也不再授予写入权限（我们踩过两次：INC-001 变砖、INC-003 占槽）。
4. 所以必须在**切槽之前**把对槽的 `lk` 换回补丁版 —— 这就是"重启前刷 lk"的全部意义。

---

## 4. 为什么"重启前"是唯一窗口

```
时间轴
 ├─ OTA 开始：update_engine 把新系统写进对槽（含官方 lk）   ← 此刻系统还在旧槽跑，root 可用
 ├─ OTA 完成：提示"立即重启"（有时 10 秒倒计时自动重启）
 │      ★ 窗口：旧系统仍在运行 → su 可用 → dd 能写对槽的 lk / init_boot
 └─ 重启：bootloader 按 BCB 启动**对槽**
        ├─ 对槽 lk = 补丁版  → 正常起新系统 ✅
        └─ 对槽 lk = 官方版  → 起不来 / 拒绝写入 → 只能售后（INC-001）
```

注意窗口的性质：这里靠的**不是** fastboot 写授权（那东西解锁后一重启就没了），
而是"**旧系统还在跑，root 还在**"——所以 `dd` 走的是块设备写入，跟 fastboot 权限完全无关。
这也是为什么"工具箱刷 lk"和"KSU 安装到未使用槽位"都能在重启前完成。

---

## 5. 为什么增量包会失败、"多试几次"就好

- vivo 的**增量包（dota）**会校验当前系统的**源分区哈希 / vbmeta**；
- 解锁 + root 之后 `boot` / `init_boot`（甚至 `lk`）都被改过 ⇒ 校验不通过 ⇒ **更新失败**；
- 失败几次后渠道会**改推全量包**（10+ GB），全量包不做源校验 ⇒ 装得上。
- 所以"多试几次"不是玄学，是**等它从增量切到全量**。CSDN 原文也写了同一句：
  "首次更新增量包会提示更新失败，之后会自动推送 10 多 G 的全量包"。

---

## 6. 为什么 KSU 必须单独"安装到未使用槽位"

- root 在 `init_boot`（GKI ramdisk），而 OTA 会把对槽的 `init_boot` 写成官方版 ⇒ **开机正常但 root 没了**；
- KSU 管理器的"安装到未使用槽位"= 给目标槽的 `init_boot` 打补丁并写入该槽；
- 和 lk 一样，必须**重启前**做，重启后旧系统没了、写不了对槽。

两个子系统的关系可以一句话概括：

> **lk / vendor_boot 决定"能不能开机"，init_boot 决定"有没有 root"。**

---

## 7. 耦合度总表（决定"什么能搬、什么必须换"）

| 分区 | 跨小版本 | 跨 OS 大版本 | 失败表现 |
|---|---|---|---|
| `lk`（补丁版） | ✅ 直接搬 | ⚠️ 需配合修 `vendor_boot` | 花屏 / 循环重启 / 槽标 unbootable |
| `vendor_boot` | 跟系统走 | 需要"兼容旧 LK"的补丁 | 花屏、驱动初始化失败 |
| `init_boot`（KSU） | ✅ 重新 patch 即可 | ⚠️ 内核线变了，LKM vermagic 可能不匹配 | 能开机但 `su` 不可用（`KsuService disconnected`） |
| `boot` | 跟系统走 | 跟系统走 | 起不来 |
| `system/vendor/…` | 必须跟系统 | 必须跟系统 | 数据损坏 / 校验失败 |

---

## 8. 风险点 ↔ 原理对照

| 风险 | 原理 | 后果 |
|---|---|---|
| 重启前没搬 lk | 对槽是官方 LK，解锁态矛盾 | 变砖（INC-001） |
| 只搬 lk，没 patch init_boot | root 在 init_boot，被 OTA 覆盖 | 能开机，没 root |
| patch 的 init_boot 与内核不匹配 | LKM vermagic 校验 | 能开机，KSU 不加载 |
| 跨大版本没修 vendor_boot | 新 vendor_boot 与旧 LK 的引导约定不同 | 花屏 / 循环重启 |
| 用增量包硬装 | 源分区哈希被改 | 反复失败（无害，但浪费时间） |
| 数据没清 | 跨大版本 FBE 元数据不兼容 | "系统空间数据被损坏" |

---

## 9. 落到我们的工具

| 社区流程 | 我们的等价操作 |
|---|---|
| 爱玩机备份当前槽 lk | `kit\02-custom\lk_xingc_748a4e10.img`（已备好）；或 `pd2509-backup.ps1` |
| 系统更新装进对槽 | 系统更新本地全量包，或时光荚（保留 lk 的话连搬都省了） |
| 重启前把 lk 刷到对槽 | `pd2509-ota-guard.ps1 -Mode restore-lk -Slot a` |
| KSU 安装到未使用槽位 | `flash-root.py --upgrade --image <目标版本 KSU 镜像>` |
| 重启 | 手动 / `adb reboot` |
| 重启前复核 | `flash-root.py --verify`（两槽 init_boot + lk 判定） |
