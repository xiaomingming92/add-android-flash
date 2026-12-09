# PD2509 · 19.11 解锁成品套件

日期：2026-12-08
设备：vivo V2509A / PD2509 / MT6993
固件：**PD2509B_A_16.0.19.11.W10**（安全补丁 2025-09-01）
最终状态：**已解锁**（`flash.locked=0`、`verifiedbootstate=orange`、`vbmeta.device_state=unlocked`），活动槽 `_b`

---

## 目录与用途

```
PD2509-19.11-unlocked-kit\
├─ 01-stock\      原厂镜像（回滚 / 对照用）
│   ├─ lk_stock_aeaf7699.img            16 MB   LK 原厂（= aeaf7699…）
│   ├─ init_boot_stock_6675f5c7.img      8 MB   init_boot 原厂（= 6675f5c7…）
│   └─ misc_stock_2cee7538.img         512 KB   misc 原厂快照（= 2cee7538…）
├─ 02-custom\     本次解锁/root 用到的定制镜像
│   ├─ lk_xingc_748a4e10.img            16 MB   **补丁 LK**（双槽同步用这个）
│   └─ init_boot_ksu_v331_663a1e00.img   8 MB   KernelSU v3.3.1 修补后的 init_boot
├─ 03-bcb\        槽位切换用的 misc 镜像（工具自带素材）
│   ├─ a_to_b_bootloader.img           4 KB    boot-fastboot + 槽位 _b
│   └─ b_to_a_bootloader.img           4 KB    boot-fastboot + 槽位 _a
├─ 04-backup-184207\   9 分区备份（两槽同版本 19.11 时的快照）
│   lk_a/b、boot_a/b、init_boot_a/b、vbmeta_a/b、misc + manifest.json
├─ 06-nebumtk\      NEBUMTK 工具本体（LK 修补/写入对槽/Xingc/双槽同步）
│   └─ NEBUMTK_UNLOCK_TOOLS.exe   30.1 MB  sha256 959aa7b6…（整目录 120.3 MB，含 platform-tools 与全部会话日志）
│      补丁功能与指纹记录见 ..\docs\TOOLS-工具与开源项目清单.md
└─ 05-apks\       管理器 / 提权工具 / 通用工具 / payload
    ├─ managers\
    │   ├─ KernelSU-vivo-59.APK       vivo 定制版（me.inkdye.vivoksu）★ root 用这个
    │   ├─ KernelSU_v3.3.1.apk        通用版（刷入能过但开机不加载，留作对照）
    │   └─ SakiSU_v4.3.0.apk          备选（vendor_boot rmvr 路线）
    ├─ root-tools\
    │   └─ Shark-v2.5-original-github-31d551a1.apk   按内核精确匹配的临时 root
    ├─ utils\
    │   ├─ 速琪工具箱-v1.0.apk              临时内核提权 + 降级工具（★ 19.11 的临时 root 就是它）
    │   ├─ MT+Manager_2.26.8_APKPure.apk     MTK 相关管理工具
    │   └─ vivo降级工具_dg_app-v1.0.apk       官方降级工具（手机端）
    └─ payload\
        ├─ preload_x300_2f55ad9c.so   362,488 B  CVE-2026-43074 临时提权 payload
        └─ X300临时root教程.txt        官方教程原文
```

### APK 哈希

```
KernelSU_v3.3.1.apk     b4a059ace71de2fa65cc7f12b1c58d55fc23ab25e057ee4230ce779742abe450
KernelSU-vivo-59.APK    43ebb3e3cbc885285bd824f351e5cca2169a4435c8bd0268584ad3c9d7248d4a
SakiSU_v4.3.0.apk       269f43a4232eacc3dcff657e7a9e1de1697e0e9732b032aa63c3034bc5b3a0ea
Shark-v2.5-original-…   31d551a1abaf745320b8d32ae3fc5c6fc207ac23dd70eeb5412b80d146fcdc52
MT+Manager_2.26.8       c770a7d23878f09317323a65c0b7334c5c7e2d2005498845fbb9350dc7607e03
vivo降级工具_dg_app      ea8c4c29e61c08faa87d2c656b31ed8eca2ae5007ede6cc634832d1ef25f3bea
速琪工具箱-v1.0          0f0d677ccfd45963a9f725b3b3fb2893225daf713af7b84808b29edf863c365e
```

> `KernelSU_v3.3.1` 与 `Shark-v2.5` 的哈希分别与 tiann/KernelSU、Yunnijian/Shark-Releases 的官方 digest 一致。

## preload.so（临时提权 payload）

```
文件   05-apks\payload\preload_x300_2f55ad9c.so
大小   362,488 bytes
sha256 2f55ad9ca39e0090c9ef204d3c3a4ac38fe67a24a768f1a4b089ca8be0c405fc
类型   ELF64 aarch64（7F 45 4C 46 02 01 01 00）
来源   酷安 @弹面面《VIVO X300临时root教程》随包资源（2026-08-18）
```

**和 NEBUMTK 的关系**：NEBUMTK wrapper 手打出来的是
`NBCH1:pd2502_mt6993_full_2f55ad9c:…` —— 这个 `2f55ad9c` 就是本文件的 sha256 前缀，
说明闭源工具里加密内嵌的 payload 就是这个公开文件，只是套了 memfd 壳
（所以我们 19.11 上被 SELinux 的 `execute_no_trans` 拦住）。直接执行本文件走
`shell_data_file`，策略放行。

教程中的用法（绑定 **29.10**）：

```sh
adb push preload.so /data/local/tmp/preload.so
adb shell chmod 755 /data/local/tmp/preload.so
adb reboot                      # 开机后不要动手机，直到自动息屏
adb shell /data/local/tmp/preload.so
adb shell /data/local/tmp/preload.so --full     # 出现 uid=0 即成功
adb shell "ls -l /data/local/tmp/cathash_su*"   # 可选：确认 cathash_su / .sock
# 加载 KernelSU：
adb shell "/data/local/tmp/cathash_su -c '$(find /data/app -name libksud.so | grep me.weishu.kernelsu | head -n 1) late-load --allow-shell --package-name me.weishu.kernelsu'"
```

> 注意：该 payload 是**按固件版本适配**的（教程基于 29.10）。在 19.11 上能否成功未验证。

## 关键哈希

```
LK 原厂         aeaf7699dcefe7567ba276185c457bb5cdc118e10fa471a7243c2e69426de274
LK 补丁         748a4e10b57d8f6e49a0f0d6279d49ba53fd9d82bb3d6e20dfa4a8fd8b3638a1
init_boot 原厂  6675f5c792ecc8453a33a554e88473b1e76c7ec9973b8d231dd34c8e0a278a3e
init_boot KSU   4bbae6434154f93f4ecf0e72358549b8f8a84bf3ae262e578e0b58150a202076   ← vivo 定制 KSU，可用
init_boot v331  663a1e0038977063f195fcc9634e7d098557a3202df732a7ef5c9d9706b73d35   ← 通用 KSU 试验品，不加载
misc 原厂       2cee75387f0aed8bb352503722e88b24a6b69003d8f01a4f03391214cf6ee47e
misc b→a BCB    e7f031d77b0c6af9aea9f01a736e73e9a2cbaadccc789947ba796695d0cd2702
misc a→b BCB    fe87bba9f28202bb00c62eb1797742c86bd64ed347328c16a244ccfdc8c33634
```

补丁 LK 的形态指纹（与工具日志一致）：`used 6,593,226 → 6,593,332 (+96)`、`cert2 1,034 → 1,124（原证书完整保留于 +90）`、`payload 5 处 / 526 字节`。

---

## 复现流程（19.11 上已验证成功）

前置：系统在 19.11、**两槽内容一致**、临时 root 可用。

> **临时 root 怎么来**：本机用的是 **速琪工具箱 v1.0**（`05-apks\utils\速琪工具箱-v1.0.apk`，
> 包名 `com.mooneclipse.assistant`）。它免解锁 BL，内置多套提权方案（速琪临时 Root / 手雷 /
> GhostLock / DirtyFrag），自动匹配设备后一键提权，成功后对接 KernelSU。
> 取证：设备上确实装过该包；MD5 `cc3749ecdf839f4616cd29566daaf964` 与公开发布版一致。

1. **备份**：9 分区导出到 `04-backup-<时间>\`（脚本 `pd2509-backup.ps1`）。
2. **写对槽**（活动槽 `_b` → 对槽 `_a`）：
   ```sh
   su -c 'blockdev --setrw /dev/block/by-name/lk_a'
   su -c 'dd if=lk_xingc_748a4e10.img of=/dev/block/by-name/lk_a bs=1M conv=fsync'
   su -c 'blockdev --setrw /dev/block/by-name/misc'
   su -c 'dd if=b_to_a_bootloader.img of=/dev/block/by-name/misc bs=4096 conv=fsync'
   ```
   校验：`lk_a = 748a4e10…`、`lk_b` 保持原厂、misc 前 4096 = `e7f031d7…`
3. **重启** → 约 30 秒进 **fastbootd**（`is-userspace: yes`、`current-slot: a`）
   → `fastboot reboot bootloader`（`is-userspace: no`）
4. **Xingc Unlock**（NEBUMTK → 品牌功能 → Vivo Xingc）→ `unlocked: yes`
5. **立刻双槽同步**（同一会话内，别重启）：
   ```sh
   fastboot flash lk_a lk_xingc_748a4e10.img
   fastboot flash lk_b lk_xingc_748a4e10.img
   fastboot set_active b
   ```
   > bootloader 下写不进去时，先 `fastboot reboot fastboot` 进 fastbootd 再刷（本机实测：bootloader 拒绝、fastbootd 放行）
6. **重启** → 可能连重启几次（正常）→ 弹"系统数据损坏/修复系统" → **选「清除全部数据」** → 清完进系统

7. **root 第一步：修补 init_boot（手机端）**
   - 安装 `05-apks\KernelSU-vivo-59.APK`（包名 `me.inkdye.vivoksu`）
     > **必须用这个 vivo 定制版**。实测通用 `KernelSU_v3.3.1.apk` 也能修补并刷入，但开机 KSU 不加载。
   - 把 `01-stock\init_boot_stock_6675f5c7.img` 传到手机（如 `/sdcard/Download/init_boot_1911.img`）
   - 打开管理器 → 安装/修补 → **选择文件** → 选它 → 输出 `kernelsu_patched_<时间>.img`
   - 拉回电脑并核对：大小必须 = `8,388,608` B，sha256 = `4bbae643…`

8. **root 第二步：刷入 init_boot（必须走 fastbootd）**
   ```sh
   adb reboot fastboot                    # 直接进 fastbootd
   fastboot getvar is-userspace           # 期望 yes
   fastboot flash init_boot 02-custom\init_boot_ksu_vivo.img
   fastboot reboot
   ```
   > 在 **bootloader** fastboot 里 `Writing 'init_boot_b' FAILED (remote: 'unknown reason')`，
   > 必须先进 fastbootd（`is-userspace: yes`）才能写。

9. **验证 root**
   ```sh
   adb shell su -c id
   # 期望: uid=0(root) gid=0(root) groups=0(root) context=u:r:ksu:s0
   adb shell su -c 'sha256sum /dev/block/by-name/init_boot_b'
   # 期望: 4bbae643…（活动槽）
   ```
   管理器界面应显示「工作中」。

## root（已完成 ✅）

最终可用组合：

| 项 | 值 |
|---|---|
| 管理器 | **vivo 定制 KernelSU**，包名 `me.inkdye.vivoksu`（来自 `05-apks\KernelSU-vivo-59.APK`） |
| init_boot | 用该管理器修补 `init_boot_stock_6675f5c7.img` → **`4bbae643…`**（`02-custom\init_boot_ksu_vivo.img`，8,388,608 B） |
| 刷入方式 | `adb reboot fastboot` → fastbootd → `fastboot flash init_boot …`（bootloader 下写会失败） |
| 结果 | `su -c id` → `uid=0(root) … context=u:r:ksu:s0` |

**走过的弯路**：先用通用 KernelSU **v3.3.1** 修 init_boot（`663a1e00…`），刷进去能写成功但开机 KSU 不加载
（`su` 不存在、`/data/adb` 未创建、管理器报 `KsuService disconnected`）。
换成 **vivo 定制版**（`KernelSU-vivo-59`）重新修补后一次成功——印证了教程那句"用我给你的 kernelsu（务必）"。

### 终态核对（实测）

```
build                       PD2509B_A_16.0.19.11.W10
slot                        _b（活动）
ro.boot.flash.locked        0            ← 已解锁
ro.boot.verifiedbootstate   orange

lk_a        = lk_b = 748a4e10b57d8f6e…8fd8b3638a1     两槽补丁 LK ✔ 一致
boot_a      = boot_b = efa847fe3abf8da4…922e45e0c     ✔ 一致
vbmeta_a    = vbmeta_b = bb5cbca484b492d8…613390bc    ✔ 一致
vendor_boot_a = vendor_boot_b = b660183f50c2d4e2…59f8a51973  ✔ 一致
dtbo_a      = dtbo_b = 5850f20fe790ef16…c37ad21c      ✔ 一致
init_boot_a = 6675f5c792ecc845…b33c293cf1             原厂（干净保底槽）
init_boot_b = 4bbae6434154f93f…c0b58150a202076         KSU 修补版（干活槽）
```

### ⚠ 注意：init_boot 两槽**故意不同**

除 `init_boot` 外，两槽其余引导链分区全部一致。`init_boot` 的差异是**有意保留的**：

| 槽 | init_boot | 角色 |
|---|---|---|
| `_b`（活动） | `4bbae643…`（vivo-KSU 修补） | 日常使用，带 root |
| `_a`（对槽） | `6675f5c7…`（原厂） | 干净保底：KSU 出问题（模块导致不开机、KSU 升级失败）时还能切回来 |

**不要为了"看起来对称"去刷 `_a` 的 init_boot。** 那会消掉唯一的干净退路，而且 `fastboot flash init_boot` 只写当前活动槽，要刷 `_a` 必须
`set_active a` → 刷 → 再切回来，中间会经历一次"从 a 启动"，风险大于收益。

> 看到两槽 `init_boot` 哈希不同，是**预期状态**，不是漏刷。

---

## 注意事项

0. **看到"系统空间数据被损坏"告警不用慌**：那是 vivo 对"系统文件被修改"的官方性校验
   （`com.vivo.daemonService` 发出，正文是"可通过下载系统更新来修复"），**不是用户数据损坏**。
   忽略即可；**绝对不要点"下载系统更新修复"**——那是完整 OTA，会覆盖补丁 LK，落回
   "已解锁 + 原厂 LK"（变砖组合）。详见 `docs\INCIDENTS-事故登记.md` 的 INC-004。

1. **不要随手 OTA 升级**：升级会往非活动槽写原厂 LK+boot，"已解锁 + 原厂 LK"正是上次变砖的组合。要升级必须先准备目标版本的补丁 LK，再按上面第 2–5 步重做。
2. **双槽同步只能用补丁 LK**（`lk_xingc_748a4e10.img`），原厂 LK（`01-stock`）只用于回滚/救急。
3. **写权限是会话级的**：Xingc 之后的写窗口一重启就失效；bootloader 拒绝写时用 fastbootd。
4. 备份与镜像哈希在 `04-backup-184207\manifest.json` 与本文档里都有，刷前先比对。
