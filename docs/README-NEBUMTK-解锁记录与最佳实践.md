# PD2509（vivo X300）NEBUMTK 解锁全流程记录与最佳实践

日期：2026-12-08
设备：vivo V2509A / PD2509 / MT6993
工具：NEBUMTK_UNLOCK_TOOLS.exe（2026-08-08 构建）

---

## 一、版本与槽位事实

| 构建 | 版本 | 安全补丁 | 内核 | 备注 |
|---|---|---|---|---|
| 16.0.19.11 | 2025-10-25 | 2025-09-01 | 6.12.23-android16-5-gb9f62917cfba | NEBUMTK 提权被 SELinux 拦 |
| 16.0.30.15 | 2026-09-04 | 2026-08-01 | 6.12.58-android16-6-g0a092cc0037a | Shark 可提权（libk61258） |
| 16.0.30.20 | 2026-09-19 | 2026-08-01 | 同 30.x 线 | 11-18 曾在此版本提权成功 |

**OTA 只写非活动槽**：从 19.11 升级到 30.15 后，`_a` 仍是 19.11 的系统/LK，`_b` 才是 30.15。两槽不同版本是后续所有选错镜像的根源。

---

## 二、今天踩的坑（按发生顺序）

1. **19.11 上工具提权失败**
   `preload exit=1`，logcat 抓到 AVC：
   `avc: denied { execute_no_trans } for /memfd:nebumtk-preload (appdomain_tmpfs) scontext=u:r:shell:s0 permissive=0`
   → Android 16（SDK 36）策略不允许 shell 域执行 memfd 里的 payload。

   **视频教程里对此有明确说明**（0:00:41–0:00:45 两句字幕）：
   > 一是使用 vivo 官方的降级工具进行降级（资源中有官方降级工具）
   > 二是自行去寻找有没有你这个版本的 preload 文件

   也就是说：**工具的提权 payload 是和固件版本绑定的**，手上没有对应版本的 `preload` 就会 `exit=1`。正确做法不是硬试，而是——
   - 用配套的 **vivo 官方降级工具** 把机器刷到工具支持的那个版本，或
   - 去拿到**本版本对应的 preload 文件**

   这也解释了为什么 30.20（11-18）和 30.15（本次用 Shark）能提权，而 19.11 不行。

2. **改用 Shark 成功提权**
   内核 `6.12.58-android16-6-g0a092cc0037a` 在 Shark 支持列表内（`libk61258.so`）；需要先装 KernelSU 管理器 APK + Shizuku（或它自带的 shell）。

3. **手动 `dd` 写 misc 埋雷**
   把 `b_to_a_bootloader.img` 的 4 KB 直接 dd 进 misc，只覆盖了 BCB 命令和部分 `bootloader_control`，把两个槽刷成了 `slot-unbootable: yes`、`retry-count: 0`。

4. **解锁后把原厂 LK 刷回去 = 致命一步**
   担心"补丁 LK 验不过 boot"，把 `lk_a`/`lk_b` 换回原厂 LK。结果：
   - 丢掉"补丁 LK 可正常启动"的能力
   - 丢掉写入授权（`unlock2`）

   视频教程（00:01:51 处"双槽同步"界面）显示：这一步选的是
   `NEBUMTK_Backup_<机型>_<SN>_<时间>\verified_lk_xingc.bin` —— 也就是
   **"检测并修补"产出的补丁 LK**，不是备份出来的原厂 `verified_lk.bin`。
   我们把方向做反了：应当用补丁 LK 做双槽同步，而不是把原厂 LK 刷回去。
   原厂那份（`verified_lk.bin` / "还原双槽原 LK"）只在回锁/救急时用。

5. **写入授权是"跃迁级"的**
   只有在 **locked → unlocked 那一次 Xingc 跃迁**时才会同时拿到 fastboot 写权限。重启后授权消失；设备已是 unlocked 时再跑 Xingc，工具报"完成"，但不会重新授权 —— 所有 `Writing 'xxx'` 都是 `FAILED (remote: 'unknown reason')`，连 `boot_b`/`vbmeta_b` 都一样。

6. **vivo 这版 LK 不支持标准解锁命令**
   `fastboot flashing lock` / `flashing unlock` / `oem unlock` 全部 `unknown command`，所以无法"锁回去再解锁一次"来重新拿授权。

7. **官方降级工具依赖 ADB**
   设备进不了系统就没有 ADB，官方工具（`官方降级工具_1.1.1.exe`）用不上。

8. **唯一还能成功的"写"操作**
   `fastboot format:f2fs userdata` —— mkfs 在设备端执行，输出 `Info: format successful`（后续 `Writing 'userdata' FAILED` 只是主机镜像回写被拒，不影响格式化结果）。

---

## 三、最佳流程（下次照这个做）

### 0. 版本选择
留在 **30.x**（30.15 / 30.20），不要停在 19.11 —— 19.11 的 SELinux 会拦工具提权，且 Shark 只认 6.12.58 那条线。

### 1. 提权
优先 Shark：装 KernelSU 管理器 APK → Shizuku 用 ADB 拉起 → Shark 一键越狱。
成功标志：`adb shell su -c id` → `uid=0`。

若一定要用 NEBUMTK 自己的提权：**先确认它有你这个固件版本的 preload**。没有就别硬试（只会 `exit=1` + 反复重启），按视频给的两条路走：

1. 用 `官方降级工具_1.1.1.exe` 把机器刷到工具支持的版本
2. 或者去弄到**当前版本对应的 preload 文件**

### 2. 备份（root 会话内立刻做）
9 个分区：`lk_a/lk_b`、`boot_a/boot_b`、`init_boot_a/init_boot_b`、`vbmeta_a/vbmeta_b`、`misc`。
脚本：`pd2509-backup.ps1`（输出目录带时间戳 + manifest.json）。

### 3. LK 修补（离线，不需要设备）
源 LK 选**当前活动槽**的 `lk`，目标机型选 `vivo X300 Pro (PD2502)`，输出 `lk_<slot>_xingc.img`。
合格指纹：`patch: xingc-*` 三条 OK、`structure:diff: only xingc sites changed`、`cert2_growth=90`、`size:output fits`。

### 4. 写入对槽（用工具按钮，不要手动 dd misc）
工具的"预备流程 → 写入对槽"会同时写 `lk`（对槽）和 **misc**（含完整 `bootloader_control` 与 `boot-fastboot` BCB）。
这一步需要临时 root。

### 5. 重启 → 对槽补丁 LK → fastbootd → bootloader
设备会先起 fastbootd（`is-userspace: yes`），再 `fastboot reboot bootloader` 进入 bootloader。

### 6. Xingc 解锁
品牌功能 → Vivo Xingc → Xingc Unlock。
成功标志：`fastboot getvar unlocked` → `unlocked: yes`、`secure: no`。

### 7. 立刻做"双槽同步"（最关键的一步）
Fastboot 分区页 → 同步双槽 → 选中**当前构建**的补丁 LK → 确认。
它会：刷 `lk_a` + `lk_b` → `set_active` 回原槽 → 重启。

> 必须在 Xingc 之后的**同一个开机周期**内完成。一旦重启，写授权就没了，再想刷就全是 `unknown reason`。

### 8. 处理"修复系统"弹窗
手机会连续重启若干次（文档说 10 次内正常）。
出现 **"修复系统"** 提示时，**必须选"清除全部数据"**。选"修复系统"会直接变砖。

### 9. root（可选）
**必须用 vivo 定制 KernelSU**（配方里那个 `KernelSU-vivo-59.APK`，包名 `me.inkdye.vivoksu`）；
通用 KernelSU v3.3.1 修出来的 init_boot 能刷进去但开机不加载（`KsuService disconnected`）。

步骤：管理器修补 `init_boot` → `adb reboot fastboot` → fastbootd 里
`fastboot flash init_boot <修补镜像>`（**bootloader 下写会 `unknown reason`**）→ 重启 → `su -c id` 验证。

---

## 四、五条铁律

1. **解锁后绝不把原厂 LK 刷回去。** 原厂 LK + 已解锁状态 = bootloader 认定无槽可启动，且进入"拒绝一切写入"的受限状态。
2. **两个槽必须是同一构建。** 混版本（`_a` 19.11 + `_b` 30.15）会让"该用哪份补丁 LK"变成陷阱。
3. **写入/双槽同步必须在 Xingc 之后的同一会话内完成。** 授权不跨重启。
4. **不要手动 dd misc。** 工具写的是完整 `bootloader_control`；手动 dd 只会毁掉槽位标记。
5. **不要指望售后工具在无系统的情况下工作。** 它依赖 ADB。

---

## 五、故障判断顺序（出问题先按这个走）

1. 能进哪个模式？ bootloader fastboot / fastbootd / recovery —— 决定后面所有选项。
2. `fastboot getvar all` 看 `slot-unbootable` / `slot-successful` / `retry-count` / `unlocked` / `secure`。
3. 试写一个分区（如 `fastboot flash boot_b boot_b.img`）：
   - `Writing OKAY` → 写授权在，可以继续修
   - `Writing FAILED (remote: 'unknown reason')` → 授权不在，别再反复试
4. 写入被拒且无法重新跃迁（不支持 `flashing lock`）→ 官方工具（需 ADB）→ 都不行 → 售后 / 9008 授权线刷。

---

## 六、本次最终状态（2026-12-08）

> 事故的完整档案（时间线、现象、操作序列、根因、代价、修复）见
> `docs\INCIDENTS-事故登记.md` 的 INC-001。以下只是结论摘要。

- 两槽 `slot-unbootable: yes`、`retry-count: 0`
- `unlocked: yes`、`secure: no`
- 所有分区的 `Writing` 均被拒（含 boot/vbmeta/init_boot/lk/misc）
- `userdata` 已用 `format:f2fs` 重新格式化
- bootloader / fastbootd / recovery 均无法启动系统
- **处理方式：送售后线刷**（刷 30.x，保留或回锁均可），回来重新按"第三节"的流程做

## 七、目录结构（2026-12-08 整理后）

```
vivo\
├─ README-NEBUMTK-解锁记录与最佳实践.md   ← 本文档
├─ PD2509-19.11-unlocked-kit\             ← ★成品套件：解锁用的全部镜像 + payload + 备份
│   ├─ 01-stock\                          原厂 LK / init_boot / misc
│   ├─ 02-custom\                         补丁 LK（748a4e10）、KSU 修补 init_boot
│   ├─ 03-bcb\                            a_to_b / b_to_a 槽位切换镜像
│   ├─ 04-backup-184207\                  9 分区备份（两槽一致时）
│   ├─ 05-apks\                           三种管理器 APK + payload\preload_x300_2f55ad9c.so
│   └─ README.md                          套件说明（哈希、复现步骤、注意事项）
├─ NEBUMTK-static-inspection-20261118\    ← 唯一工具副本（含 workspace\logs 全部会话日志）
├─ vivo iQOO解锁\                          ← 教程 docx/mp4、驱动、极光工具、10.20 固件包
├─ X300获取临时root教程及工具\              ← UotanToolbox 安装包（酷安资源包）
├─ X300获取临时root教程及工具.rar            ← 上面的原始压缩包（payload 来源）
├─ PD2509-19.11-archive-20261208\         ← 19.11 归档（取证 + 早期补丁 LK）
├─ PD2509-partitions-20261208-012329\     ← 30.15 备份
├─ PD2509-partitions-20261208-092303\     ← 30.30 备份
├─ PD2509-original-partitions-20261118-021627\  ← 30.20 备份
├─ PD2509-offline-LK-test-20261118\       ← 30.20 的补丁 LK 尝试产物
├─ PD2509-misc-backup-20261118-032146\    ← misc 备份
├─ nebumtk-nut-oss\                       ← 开源源码（流程与校验逻辑参考）
├─ apk\                                   ← 收集的 APK（CoolApk、KernelSU 各版本、SakiSU 等）
├─ tools\                                 ← ffmpeg / 7zip
├─ PD2509B_A_16.0.19.11 / 29.10 / 30.20.W10-update-full.zip   ← 三个全量包
├─ TimerRoot-Next-v1.0.0.apk              ← CVE-2026-98260 一键临时 root（内核精确匹配）
├─ Shark-v2.5.apk                         ← 6.12.58 内核的临时 root
├─ shizuku-v13.6.0.apk                    ← Shark 的驱动环境
├─ pd2509-recon.ps1 / pd2509-backup.ps1   ← 只读侦察 / 9 分区备份
└─ archive-20261208\                      ← 其余归档（见其中 README.md）
```

## 八、去售后前的注意事项
- 设备现在是 unlocked + 橙字 "not verified"，售后可能判定保修失效，建议只描述现象（开机无限重启、进不了系统）。
- 要求刷回 **30.x**（与 6.12.58 内核同线），避免 Shark 漏洞链失效。
- 问清楚刷完是 `unlocked` 还是回锁；回锁也不影响以后按流程重新解锁。

---

## 九、售后刷回后的二次尝试（30.30）——补丁 LK 不可启动

售后实际刷的是 **PD2509B_A_16.0.30.30.W10**（不是 30.20），并且**回锁**了（`flash.locked=1`）。

| 项 | 值 |
|---|---|
| 构建 | PD2509B_A_16.0.30.30.W10（incremental compiler261022205423） |
| 安全补丁 | 2026-08-01 |
| 内核 | `6.12.58-android16-6-gdd6fd5c98918-abogki543627742-4k` ← Shark 支持列表内 |
| 活动槽 | `_b` |
| 锁状态 | locked |

执行记录：

1. **提权**：Shark 一键越狱成功（该内核在支持列表内），`su -c id` → `uid=0`；过程中 SELinux 被置为 Permissive。
2. **备份**：`PD2509-partitions-20261208-092303\`。售后把两个槽刷成了一模一样：
   `lk_a = lk_b = 324e7ad0…2358f3`、`boot_a = boot_b`、`init_boot_a = init_boot_b`、`vbmeta_a = vbmeta_b`。
3. **LK 修补**：`324e7ad0…` → `30806c0c…d730cd`，指纹正常（5 处改动 / 526 B / cert2 +90 / 插入点 0x1b577a）。
4. **写入对槽**：`dd` 到 `lk_a` **成功**（说明 2026-08-01 这条"8 月边界"没有拦截 dd 写入），并把
   `misc_vivo_common\b_to_a_bootloader.img` 写入 misc（`boot-fastboot` + 槽位 `_a`）。
5. **结果：失败。** 重启后设备按 misc 去启动 `_a` 的补丁 LK → 起不来 → bootloader 把
   `_a` 标为 `slot-unbootable: yes`，回退到 `_b`，系统正常启动（30.30、仍锁定）。

**结论：这份补丁 LK 在 30.30 上不可启动。** 而在 19.11 上同一套补丁是可以启动的（起过 fastbootd），
所以"补丁 LK 能否启动"是**跟具体 build 绑定**的，不能从别的版本类推。

### 遗留事项

- ~~`lk_a` 装的是补丁版且被标 `slot-unbootable`~~ → **已还原**：重新用 Shark 提权后，把备份里的
  `PD2509-partitions-20261208-092303\lk_a.img`（`324e7ad0…`）dd 回 `lk_a`，校验哈希与 `lk_b` 一致；
  SELinux 也已用 `setenforce 1` 恢复成 Enforcing。
- 仍留在 misc 里的 `slot-unbootable:a` 标记不影响 `_b` 启动；等真正解锁后的"双槽同步"或 `_a` 成功启动时会重写。

### 下一步可选

| 选项 | 说明 |
|---|---|
| A | 等作者发布适配 30.30 的补丁/payload，再按第三节流程重做 |
| B | 用官方工具降到 **30.20**（有全量包），先确认内核能否 Shark 提权，再验证该版本的补丁 LK 能否启动 |
| C | 降到 19.11（补丁 LK 已验证可启动），但 19.11 上没有可用提权 → 不推荐 |

---

## 十、最终成功的完整流程（2026-12-08 19:00，已解锁）

结论：**走 19.11 + 补丁 LK + Xingc + 立刻双槽同步** 这条路成功。

### 起始状态

售后刷的是 30.30 且回锁；先按第九节试过 30.30（补丁 LK 起不来），随后降级。

### 步骤

1. **降级到 19.11**（官方工具 + `PD2509B_A_16.0.19.11.W10-update-full.zip`）
   - 结果：`_a` = 19.11 活动槽，`_b` 仍是 30.30
   - 出现"系统空间数据被损坏"——19.11 系统配 30.30 的 userdata，FBE 解不开

2. **用系统升级入口平刷同版本 19.11**
   - 这一刷同时解决：数据损坏（重新初始化 userdata）+ A/B 不一致（把非活动槽也刷成 19.11）
   - 刷完状态：两槽完全一致，活动槽 `_b`
     - `lk_a = lk_b = aeaf7699…`、`boot_a = boot_b = efa847fe…`、
       `init_boot_a = b = 6675f5c7…`、`vbmeta_a = b = bb5cbca4…`

3. **提权**：用 **速琪工具箱 v1.0**（`com.mooneclipse.assistant`）一键临时提权，拿到 `uid=0`。
   它免解锁 BL、内置多套方案自动匹配，成功后对接 KernelSU。

4. **备份**：`PD2509-partitions-20261208-184207\`（9 分区）

5. **补丁 LK**：直接用现成的 `PD2509-19.11-archive-20261208\patched-lk\lk_a_xingc.img`
   - `748a4e10…38a1`（源 = 19.11 原厂 `aeaf7699…`，5 处改动 / 526 B / cert2 +90）

6. **写入对槽**（活动槽 `_b` → 对槽 `_a`）：
   ```
   dd lk_a_xingc.img          → /dev/block/by-name/lk_a
   dd misc_vivo_common\b_to_a_bootloader.img → /dev/block/by-name/misc
   ```
   - 校验：`lk_a = 748a4e10…`、`lk_b = aeaf7699…`、misc 前 4096 = `e7f031d7…`

7. **重启**：约 30 秒后进入 **fastbootd**（`is-userspace: yes`、`current-slot: a`）
   → `fastboot reboot bootloader` → `is-userspace: no`

8. **Xingc Unlock**（工具 品牌功能 → Vivo Xingc）
   - 成功：`unlocked: yes`

9. **立刻双槽同步**（不停顿、不重启）：
   ```
   fastboot flash lk_a lk_a_xingc.img    → OKAY
   fastboot flash lk_b lk_a_xingc.img    → OKAY
   fastboot set_active b                 → OKAY
   ```
   注意：`getvar current-slot` 仍显示 `a`，切槽在重启后生效。

10. **重启 → 多次重启（正常）→ 弹"系统数据损坏/修复系统" → 选「清除全部数据」→ 清完进系统**

### 最终状态（已验证）

```
build                       PD2509B_A_16.0.19.11.W10
security_patch              2025-09-01
slot                        _b
ro.boot.flash.locked        0        ← 已解锁
ro.boot.verifiedbootstate   orange
ro.boot.vbmeta.device_state unlocked
sys.boot_completed          1
```

### 与之前失败的关键差别

| 之前（变砖） | 这次（成功） |
|---|---|
| 解锁后把**原厂 LK** 刷回双槽 | 解锁后立即把**补丁 LK** 刷双槽 |
| 写入/同步拖到重启之后 | 在 Xingc 同一个会话内完成 |
| 两槽版本不一致（19.11 + 30.15） | 两槽同版本 19.11 |
| 挑了个补丁 LK 起不来的 build（30.30） | 用补丁 LK 已验证可启动的 19.11 |

### root（已完成 ✅）

- 用 **KernelSU v3.3.1** 修补 init_boot（`6675f5c7…` → `663a1e00…`）→ 刷入成功但 **KSU 不加载**
  （`su` 不存在、`/data/adb` 未创建、管理器报 `KsuService disconnected`）。
- 换 **vivo 定制 KernelSU**（`KernelSU-vivo-59.APK`，装出来包名 `me.inkdye.vivoksu`）重新修补
  init_boot → `4bbae643…` → 走 fastbootd 刷入 → **一次成功**：

```
su -c id → uid=0(root) gid=0(root) context=u:r:ksu:s0
```

  这印证了教程那句"用我给你的 kernelsu（务必）"——vivo 上通用版不工作。

### 终态（2026-12-08 19:10 实测）

```
build                       PD2509B_A_16.0.19.11.W10
slot                        _b
ro.boot.flash.locked        0
ro.boot.verifiedbootstate   orange
lk_a = lk_b                 748a4e10…38a1        （两槽补丁 LK）
init_boot_a                 6675f5c7…c293cf1     （对槽原厂）
init_boot_b                 4bbae643…0a202076     （活动槽 vivo-KSU 版）
root                        uid=0（u:r:ksu:s0）
```

### 关于 payload 的重要发现

NEBUMTK wrapper 输出的 `NBCH1:pd2502_mt6993_full_2f55ad9c:…` 里那串 `2f55ad9c`，
正是公开 `preload.so` 的 sha256 前缀（`2f55ad9ca39e0090…`）。即：
**闭源工具加密内嵌的提权 payload 就是这个公开文件**，区别只在执行方式——
工具用 memfd（19.11 上被 SELinux 拦），教程用 `/data/local/tmp` 直接执行（策略放行）。
