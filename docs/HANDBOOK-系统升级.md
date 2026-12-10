# 系统升级手册（已解锁 BL 的 PD2509）

适用：本机已完成解锁 + root（19.11 / vivo-KSU），要换到其它固件版本时使用。
日期：2026-12-08

> ⚠️ **历史文档（2026-12-10 起）**：流程 A 第 5 步"刷完起不来再补刷补丁 LK"已被
> `docs/ASSESSMENT-29.10-升级评估.md` §2.2 判定不闭环——目标槽换成原厂 LK 后就没有写窗口了。
> 现行流程见 `docs/WORKFLOW-解锁机的定制升级.md` 与
> `.add/plans/2026-12/10/add-flash-升级玩法通用化-plan-v1.md`；本文只保留历史取证价值。

---

## 一、先搞清三件事（不搞清别动手）

**1. 升级只写"非活动槽"，然后切过去**
官方工具/系统升级都是往非活动槽写完整固件，完成后切换活动槽。证据（本机 19.11 → 30.15 那次）：

```
刷完：_a = 19.11（旧）   _b = 30.15（新）   活动槽 = _b
```

也就是说：**旧系统 + 旧补丁 LK 会留在另一个槽里**，这是唯一的退路。

**2. 补丁 LK 与固件版本强绑定**

| 版本 | 补丁 LK 能否启动 |
|---|---|
| 19.11 | ✅ 能（起过 fastbootd，完整解锁成功） |
| 30.30 | ❌ 不能（写入成功，重启后 `slot-unbootable:a`，回退） |

所以升级后**必须为新版本重新打补丁 LK**，并先验证它能启动，再谈双槽同步。

**3. 跨版本必须清数据**
vivo 的 FBE 加密与系统版本绑定，19.11 系统 + 30.x 的 userdata → 提示"系统空间数据被损坏"。处理方式只有一个：**清除全部数据**（弹窗里选它，别选"修复系统"）。

---

## 二、升级前 checklist

- [ ] 目标版本**全量包**在手（本地 zip，不是在线增量）
- [ ] 当前 9 分区备份（`pd2509-backup.ps1`）+ 当前 LK 哈希记下来
- [ ] **临时提权手段**（最大变量：新系统上可能一时没有 root）
  - Shark：需 `uname -r` 精确匹配
  - preload.so：需固件版本匹配
- [ ] 官方降级/升级工具（`官方降级工具_1.1.1.exe`）
- [ ] `payload-dumper-go`（可选，但强烈建议：能从全量包里**提前**解出目标版本的 `lk` / `boot` / `init_boot`）
- [ ] 能进 fastboot（音量下 + 电源）与 fastbootd（`adb reboot fastboot`）

---

## 三、推荐流程（A：先备好新版本补丁 LK）

> 核心思想：**在切槽之前，就把目标版本的补丁 LK 准备好**，避免"已解锁 + 原厂 LK"这个状态。

### 第 1 步：备份当前状态
```sh
powershell -ExecutionPolicy Bypass -File scripts\pd2509-backup.ps1
# 记下 lk_a / lk_b / init_boot_* / vbmeta_* 的哈希
```

### 第 2 步：从全量包里解出目标版本的分区
用 `payload-dumper-go`（单文件工具）：

```sh
payload-dumper-go -p lk,boot,init_boot,vbmeta 目标版本-update-full.zip
```
输出目录里会得到 `lk.img`、`boot.img` 等（注意：这是**出厂镜像**，不是你机器上的当前内容）。

### 第 3 步：给目标版本的 LK 打补丁
- NEBUMTK → 品牌功能 → Vivo LK 修补 → 源选**刚解出的 `lk.img`** → 目标机型 `vivo X300 Pro (PD2502)`
- 核对指纹（每次都应该一样）：
  ```
  patch: xingc-* 三条 OK
  structure:diff: only xingc sites changed
  cert2_growth=90，size:output fits
  payload 5 处 / 526 字节
  ```
- 产物命名成 `lk_xingc_<版本>.img` 存档

### 第 4 步：刷入目标版本（会切槽）
用官方工具刷全量包，或系统升级入口平刷/升级。刷完它会切到新槽并重启。

### 第 5 步：首次启动后立刻处理 LK
- 如果进了系统 → 继续第 6 步
- 如果循环重启 → 进 **fastboot**（音量下 + 电源）→ `fastboot reboot fastboot` 进 **fastbootd**：
  ```sh
  fastboot flash lk_a lk_xingc_<版本>.img     # 两槽都刷，先保证能启动
  fastboot flash lk_b lk_xingc_<版本>.img
  fastboot set_active <目标槽>
  fastboot reboot
  ```

### 第 6 步：清数据
如果弹"系统数据损坏/修复系统" → **选「清除全部数据」**（选"修复系统"直接寄）。

### 第 7 步：重新 root
1. 临时提权拿到 `uid=0`
2. 备份新版本的 9 分区
3. 用 **vivo 定制 KernelSU**（`me.inkdye.vivoksu`）修补**新版本的** `init_boot.img`
4. `adb reboot fastboot` → fastbootd 里 `fastboot flash init_boot <修补镜像>`
    （**bootloader 下写会 `unknown reason`，必须 fastbootd**）
5. `adb shell su -c id` 验证

### 第 8 步：双槽同步（收尾）
确认新系统能正常启动、root 可用后，把**新版本的补丁 LK**刷进两槽：

```sh
adb reboot fastboot
fastboot flash lk_a lk_xingc_<版本>.img
fastboot flash lk_b lk_xingc_<版本>.img
fastboot set_active <目标槽>
fastboot reboot
```

---

## 四、流程 B：来不及准备补丁 LK 时（兜底）

1. 照常刷目标版本 → 切槽重启
2. 多数情况下**解锁状态 + 原厂 LK 仍能启动**（本机验证过），进系统后：
3. 临时提权 → 备份 → 用**当前版本的原厂 LK**（从备份或 OTA 解出）打补丁 → 对照第 8 步刷两槽
4. 如果起不来：进 fastboot → `set_active` 回旧槽 → 旧版本 + 旧补丁 LK → 能进系统就重来；不能进就官方重刷旧版本

> 兜底路径的代价：会有一段时间处于"已解锁 + 原厂 LK"，**不要在这个状态长期使用、更不要再去 OTA**。

---

## 五、失败分支速查

| 现象 | 处理 |
|---|---|
| 开机循环、屏幕闪 vivo logo | 进 fastboot → `fastboot reboot fastboot` 进 fastbootd → 刷补丁 LK → `set_active` → 重启 |
| 提示"系统空间数据被损坏" | 恢复/修复弹窗选**清除全部数据**；或在 fastbootd 里 `fastboot -w` |
| `Writing 'xxx' FAILED (remote: 'unknown reason')` | 通道不对：bootloader 拒绝，改用 **fastbootd** |
| `set_active` 报 `not allowed on locked devices` | 说明设备已回锁，需要重新解锁（走完整解锁流程） |
| 连 fastboot 都进不去 | 售后 / 9008 授权线刷 |

---

## 六、绝对不要做的事

1. **不要在没有新版本补丁 LK 的情况下直接 OTA**，然后就这么用着（"已解锁 + 原厂 LK"是最危险的状态组合）。
2. **不要用"还原双槽原 LK"**去替代双槽同步。
3. **不要在 bootloader 里硬刷**——`unknown reason` 就是权限/通道不对，换 fastbootd。
4. **不要混版本槽**（A 槽一个版本、B 槽另一个版本）去做写入对槽 + Xingc，补丁 LK 大概率起不来。
5. **升级完不要立刻再升级**：每次升级都要重走一遍"准备补丁 LK → 刷 → 验证 → 双槽同步"。

---

## 七、版本适配记录（实测）

| 固件 | 内核 | 提权 | 补丁 LK | 结论 |
|---|---|---|---|---|
| 16.0.19.11 | 6.12.23-…-gb9f62917cfba | **速琪工具箱 v1.0 ✅**（免解锁 BL） | ✅ 可启动 | **当前可用基线** |
| 16.0.30.15 | 6.12.58-…-g0a092cc0037a | Shark ✅ | 未验证 | — |
| 16.0.30.20 | 6.12.58 线 | Shark（11-18 曾成功） | 未验证 | — |
| 16.0.30.30 | 6.12.58-…-gdd6fd5c98918 | Shark ✅ | ❌ 起不来 | 不可用 |

> 新增版本时把这一行补齐——它决定了「升级值不值得做」。

---

## 八、固件全量包（官方直链）

域名 `sysuptxdl.vivo.com.cn` 是 vivo 官方 OTA 分发，链接无鉴权、可直接下。

| 版本 | 官方直链 | 大小 | 本地文件 |
|---|---|---|---|
| **16.0.19.11.W10**（当前基线） | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/2025102507490279bca7e8bbe9655549717ea03d2a02b4.zip | 14,065,309,033 B（13.10 GiB） | `PD2509B_A_16.0.19.11.W10-update-full.zip` |
| **16.0.29.10.W10**（升级目标） | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/202607242127205ad35518e5c50507d7a77c8c34fa97d5.zip | 14,238,079,667 B（13.26 GiB） | `PD2509B_A_16.0.29.10.W10-update-full.zip` |
| 16.0.28.36.W10（另一 OS6 构建，**已下载/已解析**） | https://sysuptxdl.vivo.com.cn/upgrade/oem/files/20260710021750f8f49ab0f0fb659c1bfa678474e94b17.zip | 14,187,423,243 B（13.21 GiB） | `PD2509_A_16.0.28.36.W10-update-full.zip` |
| 16.0.30.20.W10 | 暂无直链（本地有包；metadata 显示是 `dota` 增量，不是 full） | 14,336,426,297 B（13.35 GiB） | `PD2509B_A_16.0.30.20.W10-update-full.zip` |

- 19.11 的直链由用户提供（2026-12-09 记录）；29.10 的直链来自 `X300临时root教程.txt` 官方资源包里的下载地址。
- 28.36 的直链由用户提供（2026-12-09），已下载并解析（`inspect_ota.py`）：
  `package-type=full`、`anti-rollback=2`、安全补丁 **2026-05-01**、`hardware-device=PD2502MA|PD2509MA`（与本机相符）、
  40 个分区、`lk` = 6,565,888 B。它比 29.10 旧两周、补丁旧一个月，**除非 29.10 出问题，否则没有理由选它**。
- **注意型号前缀**：28.36 是 `PD2509_A_16.0.28.36`，我们手上的是 `PD2509B_A_16.0.29.10` / `PD2509B_A_16.0.19.11`。
  两者都是 PD2509 平台（`hardware-device=PD2502MA|PD2509MA`），但**刷之前必须核对包内 metadata 的 `hardware-device` 与 `vota-oem`**。
- 两个链接的时间戳与包内 `post-timestamp` 吻合（19.11 → 2025-10-24/25，29.10 → 2026-07-24），可作交叉校验。
- **未做在线下载校验**（本机 shell 的 TLS 被沙箱限制，`curl` 报 `SEC_E_NO_CREDENTIALS`）。
  下载后先对表里的字节数，再对 sha256（见下）。

### 本地包 sha256（2026-12-09 实算，42 GB 全量校验）

```
fd6cad300461010f79c9be94b1a79bed9131cbee8d2a03aea13094c9e88fe10e  PD2509B_A_16.0.19.11.W10-update-full.zip   (14,065,309,033 B)
18bfed0db3b1fe755e9c07a4a86c38c9a186fbbaad908adc3a6a5389ef479634  PD2509B_A_16.0.29.10.W10-update-full.zip   (14,238,079,667 B)
472939f8b0537cba116cdd2da563895165fd6527384062fc67aa80ad2b4ad532  PD2509B_A_16.0.30.20.W10-update-full.zip   (14,336,426,297 B)
1c96995fe47e59a4b1176691b4ed63f6bce1aa02808d59f0ea1dad27ff1cd89d  PD2509_A_16.0.28.36.W10-update-full.zip    (14,187,423,243 B)
```

> 重下回来先比大小、再比 sha256；两者都对才算拿到同一个包（包内 `payload.bin` 的
> `FILE_HASH` 是另一套哈希，别混用）。原始记录：[`firmware-sha256.txt`](firmware-sha256.txt)。
