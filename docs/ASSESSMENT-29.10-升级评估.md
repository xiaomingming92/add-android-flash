# 29.10 升级评估（已解锁 + root 的 PD2509）

日期：2026-12-09
设备：vivo V2509A / PD2509 / MT6993
现状：**PD2509B_A_16.0.19.11.W10**，`_b` 活动槽，`flash.locked=0`，KSU root 可用
问题：自动化脚本（`kit\08-root-flash\`）已跑通，能不能据此把系统升到 **29.10**？

---

## 0. 结论

| 走法 | 结论 |
|---|---|
| 直接"系统升级 → 本地升级 29.10 全量包" | **不建议（★3）**，大概率重演 INC-001 变砖 |
| 依赖"刷完起不来再进 fastbootd 补补丁 LK" | **不成立**：写权限来自补丁 LK 本身，目标槽是原厂 LK 时没有这个窗口 |
| **用时光荚（TimePod）"保留 lk"升级**（§9，新增） | **有条件 GO（★1–2）**：它把指定分区从当前槽拷到目标槽，等于把 19.11 补丁 LK 带进 29.10，绕开了"新版本 LK 补丁能不能启动"这个未知 |
| "先把补丁 LK 放进目标槽，再让系统切过去" | 可行但要新脚本 + 一次受控实验（★1–2） |
| 只做离线准备（解包 + 打补丁 + 校验） | **推荐先做（★0，零风险）** |

一句话：**脚本只覆盖了升级流程的第 7–8 步（root），而这次升级的卡点在第 2–5 步（LK 与写授权）。** 所以"脚本好了"不构成升级理由。

但 29.10 本身确实是三个包里最值得的候选 —— 见第 2 节。

---

## 1. 基线（2026-12-09 实测，未变）

```
build                       PD2509B_A_16.0.19.11.W10
slot                        _b
ro.boot.flash.locked        0
lk_a = lk_b                 748a4e10b57d8f6e…8fd8b3638a1   （两槽补丁 LK）
init_boot_a                 6675f5c792ecc845…8e0a278a3e     （原厂，干净保底槽）
init_boot_b                 4bbae6434154f93f…50a202076      （vivo-KSU 修补）
su -c id                    uid=0(root) context=u:r:ksu:s0
```

`kit\08-root-flash\flash-root.py` 今天 06:43 实跑通过（fastbootd 识别 → 刷 init_boot_b → 开机 → `su` 验证），整条链路 106 秒。
**这个状态是全项目唯一已验证"解锁 + root + 双槽补丁 LK"的可工作基线。**

---

## 2. 29.10 全量包取证（本次实际解析）

### 2.1 OTA 元数据（`META-INF/com/android/metadata`）

| 项 | 19.11 | **29.10** | 30.20 |
|---|---|---|---|
| `package-type` | full | **full** | **dota（增量，不能当全量基线）** |
| 构建时间 | 2025-10-24 | **2026-07-24** | 2026-09-18 |
| 安全补丁 | 2025-09-01 | **2026-06-01** | 2026-08-01 |
| `anti-rollback-level` | 2 | 2 | 2 |
| `ota-type` / SDK / 文件系统 | AB / 36 / erofs | AB / 36 / erofs | 同 |

- 三个包 ARB 都是 **2** → 版本间回滚**不会被 AVB 回滚计数拦住**（这一点是好消息）。
- 30.20 的包名写着 `update-full`，metadata 里却是 `dota` —— **只有 19.11 和 29.10 是可用的 full 包**。
- 全量包官方直链（含 19.11 / 29.10 / 28.36）见 `HANDBOOK-系统升级.md` 第八节。
- 另有 `PD2509_A_16.0.28.36.W10`（用户 2026-12-09 提供直链，**已下载并解析**）：
  `full` / ARB 2 / 安全补丁 **2026-05-01** / `hardware-device=PD2502MA|PD2509MA`（与本机相符）/
  `lk` = 6,565,888 B / 40 分区。它比 29.10 旧两周、补丁旧一个月，**不纳入本节比较**；
  真要换版本仍应选 29.10（newer + preload 教程基线）。

### 2.2 payload 里有什么（40 个分区）

```
lk               6,574,080 B     ← 原厂引导链，会被写进"切过去的槽"
preloader_raw    1,220,608 B
boot            100,663,296 B
init_boot         8,388,608 B
vbmeta / vbmeta_system / vbmeta_vendor
system 9.57 GB / vendor 8.32 GB / product / system_ext / odm …
```

**这是本次评估最关键的一条证据**：全量包包含 `lk`（还有 `preloader_raw`、`vbmeta`），
所以官方升级的过程必然是"**往目标槽写一整套原厂引导链，然后切过去**"。
而"已解锁 + 原厂 LK"正是 INC-001 变砖的那个组合，也是 `docs\README-NEBUMTK…` 第四节铁律 1 明令禁止的状态。

手册（`HANDBOOK-系统升级.md` 第三节）写的"刷完起不来 → 进 fastboot 转 fastbootd → 补刷补丁 LK"，
前提是**那时还写得进去**；但项目自己的结论是：

> 只有在 locked → unlocked 那一次 Xingc 跃迁时才拿到 fastboot 写权限……解锁态 + 原厂 LK = 既不再加载补丁 LK 的引导链，也不再授予写入权限。

换句话说：**目标槽换成原厂 LK 之后，补救窗口就没了。** 手册流程 A 的第 5 步在逻辑上不闭环。

### 2.3 解包链路有个新发现的坑

payload 的 `InstallOperation.type` 全部是 **14**（AOSP 只有 0/1/6/7/8…），数据是压缩流
（熵 ≈ 8.0，压缩比 1.0–22，试过 raw LZMA2/LZMA1 全部失败）。

⇒ `payload-dumper-go` 大概率直接报 `unsupported op type 14`。
手册第 2 步"用 payload-dumper-go 解出 lk.img"**尚未验证，而且可能不成立**。
可行替代：柚坛工具箱（`X300获取临时root教程及工具\UotanToolbox_…exe`）的固件解包 / vivo 专用解包器。
**这条不通，流程 A 就直接卡死** —— 必须先解决，再谈升级。

---

## 3. "脚本好了"到底值多少

| 升级步骤 | 谁在做 | 自动化覆盖 |
|---|---|---|
| 1. 备份 9 分区 | `pd2509-backup.ps1` | 有（需 root） |
| 2. 从全量包解出目标版本 lk/boot/init_boot | `payload-dumper-go`（**未验证，可能不支持**） | ❌ |
| 3. 给目标 LK 打 Xingc 补丁 | NEBUMTK GUI（闭源，离线，手动点） | ❌ |
| 4. 刷入目标版本并切槽 | 官方升级 / 系统更新入口 | ❌ |
| 5. 首次启动后补刷两槽 LK | 手工 fastboot（**前提不成立**） | ❌ |
| 6. 清数据 | 弹窗手选 | ❌ |
| 7. 修补新版本 init_boot | KernelSU-vivo 管理器（手机端选文件） | ❌ |
| 8. 刷 init_boot + 验证 su | **`flash-root.py`** | ✅（唯一被覆盖的一步） |

结论：脚本把"最后 2 分钟"变成 2 分钟；**它没有降低这次升级的主要风险**。
另外一个细节：`flash-root.py` 只写**当前活动槽**的 `init_boot`。升到 29.10 后活动槽是 `_a`，
要在切槽前把 root 备好，脚本需要加 `--slot` 参数（现在的写法用不上）。

---

## 4. 风险矩阵

| 走法 | 失败时发生什么 | 退路 | 严重度 |
|---|---|---|---|
| **A. 官方本地升级 29.10** | 目标槽原厂 LK + unlocked → 起不来 / 写不进 → bootloader 无槽可启动 → 售后线刷 + **回锁** | 只有"另一槽仍可启动"这一条，而 INC-001 证明它会连同退路一起废掉 | ★★★ |
| **B. 手工只写非活动槽（补丁 LK 同批写）** | 补丁 LK 起不来 → `_a` 标 `slot-unbootable` → 自动回 `_b`（19.11 + 补丁 LK） | 回 `_b` → 平刷 19.11 恢复（INC-002 手法） | ★–★★ |
| **C. 先做受控实验（见 §6）** | 只动 `lk_a` + misc，另一槽不动 | 回 `_b` + dd 还原 | ★★ |
| **D. 不动** | 无 | — | ★0 |

历史代价参考：INC-001 一次变砖 = 半天 + 数据全丢 + 回锁归零；INC-003 一次补丁 LK 失败 = 占一个槽、20 分钟还原。

---

## 5. 收益 vs 代价

### 5.1 29.10 带来了什么

官方升级日志（X300 / X300 Pro / X300 Pro 卫星通信版，`16.0.29.10.W10.V000L1`）：

- 网络：修复低概率 WLAN 连接失败
- 原子岛
- 系统：修复系统低概率重启，提升稳定性
- 安全补丁 2025-09-01 → **2026-06-01**（+9 个月）

（来源：[vivo 社区升级资讯 Vol.230](https://bbs.vivo.com.cn/newbbs/thread/39644995#1)、[固件页更新日志](https://onfix.cn/rom/1057913)）

即：**这是一个修 bug / 补安全的版本，不是功能版本。** 没有任何"必须升级"的硬需求。

### 5.2 代价

| 项 | 量 |
|---|---|
| 数据 | **必清空**（跨版本 FBE，手册第一节第 3 条；当前已用 43 GB） |
| 时间 | 解包 + 打补丁 1–2 h；真刷 + 清数据 + 重 root + 恢复 2–3 h；失败回滚 1–2 h |
| 保修/售后 | 再砖一次就是售后线刷 → **回锁** → 从零再解锁一遍 |
| root 生态 | 通知压制脚本、KSU 模块、`service.d` 启动项都要重装重测 |

> 顺带一个反向风险：`preload.so`（CVE-2026-43074）临时提权教程的基线正是 **29.10**，
> 说明那个版本上这条路是通的；但 29.10 之后（30.x）就换成了 Shark。升级到 29.10 **可能**保住这
> 条临时 root 退路，也可能因为模型/补丁差异失效 —— 属于未知项（§7 第 5 条）。

---

## 6. 建议路线（按顺序，A 现在就能做）

### 第 1 步（★0，零风险）：把 29.10 的"军火"离线备好

1. 解决解包：柚坛工具箱固件解包 / vivo 专用解包器 → 取出 `lk.img`、`init_boot.img`、`vbmeta*.img`、`boot.img`
2. NEBUMTK → 品牌功能 → Vivo LK 修补 → 源选 29.10 的 `lk.img` → 目标机型 `vivo X300 Pro (PD2502)`
3. `scripts\pd2509-lk-verify.ps1 -Orig lk_2910.img -Patched lk_xingc_2910.img` 复算指纹
4. 用 KernelSU-vivo 管理器修补 29.10 的 `init_boot.img`（离线选文件即可，不需要设备 root）
5. 全部产物落到 `29.10-armory\`，哈希入表

**判据（决定要不要真刷）**：

| 指纹 | 含义 |
|---|---|
| 5 段 / 526 B / growth +96 / cert2 +90 / suffix identical=YES | 与 19.11 同型，**可以往下走** |
| 结构差异出现 xingc 站点以外的改动，或 size 超限 | 与 30.30 同型，**停**（30.30 就是打得上、起不来） |
| 打不上补丁 | 停 |

注意：这只证明"补丁打得上"，**不证明"起得来"**（30.30 就是打得上起不来）。

### 第 2 步（★2，10–15 分钟）：受控实验，消掉最大的未知

未知点：**"已解锁 + 原厂 LK"到底能不能启动、能不能写？** 目前唯一证据是 INC-001（还是双槽全原厂的情况）。

实验（只动非活动槽，活动槽 `_b` 全程保持补丁 LK 作垫背）：

```
su -c 'blockdev --setrw /dev/block/by-name/lk_a'
su -c 'dd if=01-stock\lk_stock_aeaf7699.img of=/dev/block/by-name/lk_a bs=1M conv=fsync'
su -c 'dd if=03-bcb\b_to_a_bootloader.img of=/dev/block/by-name/misc bs=4096 conv=fsync'
adb reboot
```

观察并记录：能否进系统？能否 `adb`？`fastboot flash boot_a` 是 OKAY 还是 `unknown reason`？`flash.locked` 有没有变？
回收：能进系统就 `su -c dd` 把 `748a4e10…` 写回 `lk_a`；进不去就等 bootloader 回落 `_b`，再在 `_b` 上还原。

- 若实验结论是"**能启动、能写**"→ 官方 OTA 路线的风险从 ★3 掉到 ★1，**直接走"升级 + 补 LK"就行**，`flash-root.py` 的价值也随之兑现
- 若结论是"**起不来 / 写不进**"→ 永久放弃官方 OTA，只走第 3 步

### 第 3 步（★1–2）：真要升级，就换顺序

核心改动：**不要让目标槽以原厂 LK 启动过一次**。

```
1) 19.11 上跑"系统更新 → 本地升级"，装 29.10 到 _a
2) 装完（提示重启前，系统还是 19.11、root 还在）：
     su -c dd lk_xingc_2910.img        → /dev/block/by-name/lk_a
     su -c dd init_boot_ksu_2910.img   → /dev/block/by-name/init_boot_a
     su -c sha256sum lk_a init_boot_a   # 必须与军火库哈希一致
3) 重启 → 29.10（补丁 LK + KSU init_boot）→ 清数据 → su 验证
4) 失败：自动回 _b（19.11 + 补丁 LK）→ 平刷 19.11 恢复基线
```

风险点与备选：

- 官方升级器可能**不给"重启前"这个窗口**（装完立即重启）→ 备选：先 dd misc 把首发目标钉在 `_b`，
  让升级装完也回 19.11，再从 root 里从容写 `_a`，最后 dd misc 切到 `_a`
- 升级器可能**拒绝已解锁/已 root 设备**，或升级后**回锁** → 都是未知，需实测
- `init_boot` 修补依赖 KSU 模块与内核匹配（19.11 是 `6.12.23` 线，30.x 是 `6.12.58` 线，**29.10 的内核版本目前未知**，需实机 `uname -r` 确认）；
  若不加载，退路是 SakiSU（动态 vermagic + `vr.ko` 拦截，见 `SakiSU\DEVLOG-VIVO.md`）

### 第 4 步（默认选项）：不动

如果目标只是"日常用得舒服"，现在这套（19.11 + 解锁 + root + 双槽补丁 LK）已经是全部资产里最值钱的状态，
2025-09 的安全补丁对自用机也不是硬伤。**留着基线，等有明确需求或等 29.10 的补丁 LK 有人验证过再动。**

---

## 7. 决定成败的 6 个未知（按重要度）

1. **29.10 的补丁 LK 能不能启动** —— 只能真刷才知道；30.30 已证"打得上、起不来"⇒ 版本绑定，不能类推
2. **"已解锁 + 原厂 LK"能否启动/写入** —— 只有 INC-001 一次证据（且是双槽全原厂），§6 第 2 步可廉价验证
3. **官方本地升级是否接受已解锁 + root 的设备；是否回锁** —— 无先例（INC-002 平刷时设备是锁着的）
4. **payload 解包链路（op type 14）** —— 不解决就拿不到 29.10 的 `lk.img`
5. **29.10 上还有没有可用临时提权**（preload.so 教程基线是 29.10，但版本/模型匹配未验证）
6. **vivo-KSU 修补的 init_boot 在 29.10 内核上是否加载**（19.11 上通用 KSU 就不加载）

---

## 8. 附：本次评估产出的取证文件

`vivo\PD2509-29.10-inspect-20261209\`

| 文件 | 说明 |
|---|---|
| `inspect_payload.py` / `compare_packages.py` / `op_summary.py` | 直接解析 `payload.bin`（zip 内 stored，可 seek），输出分区表 / 元数据 |
| `extract_payload.py` | 分区提取器（支持标准 REPLACE 族；**type 14 目前解不了**，留作后续） |
| `payload_manifest.bin` | 29.10 的 payload manifest（38,545 B） |
| `payload_partitions.json` / `package_compare.json` | 三个包的分区/元数据对比结果 |

> 这批脚本不依赖 `payload-dumper-go`，也不碰设备；后续若解决 type 14 的解码，
> 可以直接在这里接上，做成"一键军火库"。

---

## 9. 社区已有方案与时光荚（TimePod）核查

> 本节是 2026-12-09 追加：用户提示 `vivo\apk\TimePod-v1.0.5-release(用来OTA保留lk更新系统).apk`，
> 于是把这套"解锁后还能升级"的社区方案系统性查了一遍，并对 APK 做了静态核查（只解包读字符串，没运行）。

### 9.1 三条现成路线

| 路线 | 代表 | 机制 | 适用性 |
|---|---|---|---|
| **保留分区升级** | **时光荚 TimePod v1.0.5**（`io.timepod.updater`） | OTA 写非活动槽后，把**指定分区从当前槽拷贝到目标槽**；顺带注入 Root、绕过 hash/时间戳/SPL 校验 | ★★★ 最贴合本案 |
| 旧 LK 带进新版本 + 修 vendor_boot | "LK 升级助手"/`os7_vivo_ota_helper`（[CSDN 教程](https://blog.csdn.net/weixin_42409407/article/details/168762518)，源码地址已 404） | 把当前槽 lk 写到对槽 + **提取并修补对槽 `vendor_boot`（修复对旧版 lk 的兼容性 + 移除 vivo 反 root）** + KSU"安装到未使用槽位" | ★★ 思路可借鉴（OS6→OS7 花屏重启的解法，X300 Pro 卫星通讯版实测） |
| 通用 A/B 保 root | KernelSU"安装到未使用槽位"、[V-ABHelper](https://github.com/King-Maple/V-ABHelper)（开源，Java） | 只 patch 目标槽 boot/init_boot | ★ 只管 root，不解决 vivo 的 LK 问题 |

### 9.2 TimePod v1.0.5 静态核查结论

```
包名/版本   io.timepod.updater 1.0.5 (105)
大小/哈希   3,695,006 B  sha256 3d5997db28e401ae…75fe9
签名        APK Signing Block (v2+) 存在
权限        DUMP / INTERNET / WAKE_LOCK（root 由自身 root bridge 拿）
内置        libmagiskboot.so（Magisk 修补链）、libtimepod.so（patch_update_engine）、
            avb testkey（rsa2048/4096/8192，用 AOSP 测试密钥重签镜像）、
            chromeos_update_engine protobuf（要自己改 payload manifest）
```

代码/资源里的关键证据（原文）：

```
applyPayload / calling UpdateEngine.applyPayload (afd.fd=
patch_update_engine flags=0x… / Natives.patch_update_engine threw
preserve_partitions / preservePartitions: done ok=
"OTA 完成后把指定分区从当前分区拷贝到下一个分区，保留你改过的版本"
"以下分区拷贝失败：%1$s 请检查后手动处理，已成功保留的分区不会自动回滚"
"分区保留失败" "保留分区中" "保留指定分区" "保留 Root"
KernelSU / Magisk / APatch 三套注入分支（extract next-slot stock boot → patchAVB → flash）
```

⇒ 机制就是：**① patch `update_engine` 内存绕过校验 → ② `applyPayload` 流式写非活动槽 →
③ OTA 完成后把指定分区（如 `lk`）从当前槽拷进目标槽 → ④ 修目标槽 `init_boot` 注入 root → ⑤ 重启**。

这一步恰好解掉原方案的两个死结：

1. **不用解包**：vivo 自己的 `update_engine` 认识非标准 op type 14，§2.3 的坑直接绕过；
2. **不用给 29.10 重打 LK 补丁**：目标槽直接用现有的 `748a4e10…` 补丁 LK，
   "29.10 补丁 LK 能否启动"这个最大未知因此**消失**（变成另一个更小的问题，见 9.5）。

### 9.3 关于"是否开源"

- 作者与前身：APK 里有 `你好，我是King丶枫岚`，官网版权写明 `Friends FusionUpdater | 枫岚剥壳`；
  "时光荚(原 V-AB 更新助手)"，而 **V-ABHelper 是开源的**（[King-Maple/V-ABHelper](https://github.com/King-Maple/V-ABHelper)，Java，74★）。
- 但**时光荚本体目前没找到公开仓库**：APK 里没有 github/gitee/license 字样，只有官网
  `timepod.yowal.cn`、酷安作者页、`user.yowal.cn` 一个接口；GitHub 搜 `timepod` 全是无关项目。
- 结论：**前身开源 ≠ 本体开源**。本体是 Kotlin/Compose 重写，闭源可能性大或源码未公开。
  能做的只是"静态核查 + 官方文档对齐"（本节已做），不能自审。

### 9.4 修正后的推荐流程（方案 S）

```
0) 备份 + 快照       scripts\pd2509-backup.ps1 ；scripts\pd2509-ota-guard.ps1 -Mode snapshot
1) 装 TimePod 1.0.5，设置里勾「保留指定分区」→ lk（强烈建议同时勾 preloader_raw）
2) 选 29.10 全量包 → 开始（applyPayload 写到非活动槽 _a）
3) ★重启前校验★      scripts\pd2509-ota-guard.ps1 -Mode verify -Slot a
                      lk_a 必须 = 748a4e10…；若不是 → 别重启，-Mode restore-lk -Slot a -Yes
4) 确认 init_boot_a 已注入 KSU（TimePod 认不出 me.inkdye.vivoksu 就手工 dd 自己的修补镜像）
5) 重启 → 进 29.10 → 要清数据就清 → su -c id 验证
6) 失败 → 回 _b（19.11 + 补丁 LK）→ 平刷 19.11 复原（INC-002 手法）
```

`scripts\pd2509-ota-guard.ps1` 就是第 3 步的刹车：`status / snapshot / verify / restore-lk` 四个模式，
只有 `restore-lk` 会写设备（且必须 `-Yes`）。

### 9.5 仍未消除的未知（从 6 条降到 3 条）

1. **新系统 + 旧 LK 的兼容性 —— 当前方案最大的洞**：
   已存档的 CSDN 原文（`vivo\csdn-os7-tutorial.txt`）写得很清楚，OS6→OS7 那次不是"只保留 lk 就能升"：
   > 实现原理：将当前槽位的 lk 刷写至对槽，**提取并修补对槽 vendor_boot 以修复对旧版 lk 的兼容性**
   > 并移除 vivo 的反 root 机制后刷回对槽。
   也就是说：**保留 lk 只是解决了一半，另一半在 `vendor_boot`**。TimePod 的"保留分区"只搬 lk，
   没有证据表明它会修 vendor_boot 的兼容性 → 19.11 的 LK 配 29.10 的 vendor_boot 是否花屏，未知。
   好消息是 19.11 与 29.10 同在 OriginOS 6 / SDK 36，跨大版本的那种断裂未必存在；坏消息是没法提前验证。
2. **root 注入是否认 `me.inkdye.vivoksu`**：它按内容扫描第三方 APK，但不保证。而且 CSDN 原文特别提醒：
   > 软件没有集成自动修补 ksu init_boot 功能，所以记得 ota 后重启前要在 ksu 中也点击"安装到未使用的槽位"，
   > 否则即使能顺利开机也会丢失 root 权限。
   ⇒ 兜底方案明确：**重启前用 KSU 管理器"安装到未使用槽位"，或手工 dd 我们自己的修补镜像**
   （`kit\08-root-flash\` 那套流程，加个 `--slot` 就行）。
3. **数据要不要清**：19.11 与 29.10 都是 SDK 36，可能不用清（有"保数据&保 Root"的先例），以重启后弹窗为准。

（原先的 ①"29.10 补丁 LK 能否启动"、②"能否离线解出 lk"、③"写授权窗口"已被方案 S 绕过。）
