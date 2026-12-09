# 参考资料登记（酷安 / GitHub / 镜像站 / 文章）

原则：**用了谁的东西，就登记谁**；能链到原文就链原文，不转载全文；
每一条都写清"我们用它验证了什么"和"它的局限"。

最后更新：2026-12-09

---

## 一、酷安（Coolapk）

| 名称 | 链接 | 我们从中确认了什么 | 局限 |
|---|---|---|---|
| **弹面面 · VIVO X300 临时root教程**（本项目的直接起点） | [原帖](https://www.coolapk.com/feed/73311873) ｜ [镜像](https://www.coolapk1s.com/feed/73311873) | ① 临时 root 的完整三步：`preload.so` 推送 → 重启后静置到息屏 → `--full` 取得 `cathash_su`；② 再用 `libksud.so late-load --allow-shell --package-name <包名>` 进入 KSU「越狱模式」；③ 29.10 官方直链；④ 文中注明 `preload.so` 出自 **@fl_starry / @酷狗贼**，思路来自 **@上之湖水** | 酷安正文需登录（这里用镜像）；文中包名是通用的 `me.weishu.kernelsu`，我们这台是 vivo 定制管理器 `me.inkdye.vivoksu`，**需替换包名**；仓库不重分发 `preload.so` |
| AC极光_Official · 保留分区升级的思路 | [coolapk1s 镜像 feed/73163151](https://www.coolapk1s.com/feed/73163151) | ① "假回锁 + 官方包 + 保留 `abl`/`init_boot`"可以保数据保 root；② 改过 `dtbo` 的保留 `dtbo`、改过基带的保留 `modemfw`；③ 时光荚这个工具的存在与用途 | 酷安原帖需登录且会变动，这里用镜像站；内容属经验分享，非技术规范 |

> **我们对教程做的改动**（都被实测验证过）：
>
> 1. 包名换成 `me.inkdye.vivoksu`（vivo 定制 KernelSU）；
> 2. 取件之后没有停在"临时 root"，而是用 `ksud boot-patch` 生成永久 root 的 `init_boot` 并写回；
> 3. 用 `cathash_su -c <脚本>` 而不是内联命令（adb 会拆掉带空格的引号参数）。
>
> 实测记录见 [`RECORD-19.11-to-29.10-升级实录.md`](RECORD-19.11-to-29.10-升级实录.md) §3–§4。

> 我们**没有**采用"保留分区"方案——实测它在 vivo 上会因改写 payload 导致签名丢失（错误码 17），
> 最终改为"官方升级 + 安装期 LK 守护 + 事后补 root"，见 `docs/RECORD-19.11-to-29.10-升级实录.md` §2。

---

## 二、GitHub 开源项目

| 项目 | 链接 | 用途 | 局限 |
|---|---|---|---|
| **NebuSec / CyberMeowfia** | [GitHub](https://github.com/NebuSec/CyberMeowfia)｜[CVE-2026-43074 PoC 目录](https://github.com/NebuSec/CyberMeowfia/tree/main/security-research/Ndays) | 本机临时提权所用漏洞（CVE-2026-43074，Android LPE）的**原始 PoC 出处**；`preload.so` 即该漏洞的适配产物（酷安作者完成设备适配） | 上游 PoC 面向 Pixel；本机可用的 `.so` 是第三方适配版，仓库不重分发 |
| **XingChenRS/nebumtk-nut-oss** | [GitHub](https://github.com/XingChenRS/nebumtk-nut-oss) | NEBUMTK 解锁工具的**开源基线**（`baseline/1.1` + `main`）；我们静态分析 LK 修补动作时对照过它的结构文档（`PROVENANCE.md`、`UPSTREAM-BASELINE.md`） | **AGPL-3.0-only**：本项目 MIT，**未引用其任何代码**，只做行为/结构分析 |
| **SakiSU / ReSukiSU / SukiSU-Ultra** | [SakiSU](https://github.com/XingChenRS/SakiSU)｜[ReSukiSU](https://github.com/ReSukiSU/ReSukiSU)｜[SukiSU-Ultra](https://github.com/SukiSU-Ultra/SukiSU-Ultra) | 了解 KernelSU 分支生态（NUT 的"主机侧补丁边界"就是围绕它们设计的）；判断 vivo 定制管理器属于哪一支 | 均为第三方分支，本项目不依赖、不分发 |
| **KernelSU** | [tiann/KernelSU](https://github.com/tiann/KernelSU) | `ksud boot-patch` / `ksud late-load` 的语义与参数；LKM 模式的工作方式 | 官方只支持 GKI；vivo 需要定制管理器（`me.inkdye.vivoksu`） |
| **LineageOS update_engine** | [LineageOS/android_system_update_engine](https://github.com/LineageOS/android_system_update_engine) | `error_code.h`：`kSignedDeltaPayloadExpectedError = 17` 的定义 | 非 vivo 分支，错误码语义需与 AOSP 对照 |
| **AOSP update_engine** | [platform/system/update_engine](https://android.googlesource.com/platform/system/update_engine/) | `delta_performer.cc` 的验签流程、payload v2 的签名位置 | 与 vivo 私有改动的差异不可知 |
| **Chromium update_engine 提交** | [abc7bc0f5d88…](https://chromium.googlesource.com/chromiumos/platform/update_engine/+/abc7bc0f5d88f110b463191bb8384f95d3c4230a%5E%21/) | 明确"有公钥时拒绝无签名 full payload"的代码路径（错误 17 的根因） | 老提交，仅作机制参考 |
| **NothingOS 内核（MT6878）** | [android_kernel_device_modules_6.1_nothing_mt6878](https://github.com/NothingOSS/android_kernel_device_modules_6.1_nothing_mt6878) | `touch_boost.c` 里 `freq_qos_add_request(FREQ_QOS_MAX, …)` 的用法——据此推断 `perfserv_freq` 的写入语义 | 不同 SoC；只能证明"机制同类"，不能证明"数值相同" |
| **Kill-Needless-Thermal-Limits** | [DEMONNICA/Kill-Needless-Thermal-Limits](https://github.com/DEMONNICA/Kill-Needless-Thermal-Limits) | 社区"去掉 MTK 温控/频率限制"的做法分类（改 thermal、停 daemon、写 perfmgr 节点） | 未在 PD2509 实测；它的很多做法会牺牲热安全 |
| **PerfMTK** | [juaniman/perfmtk](https://github.com/juaniman/perfmtk) | "PowerHAL 拦截 → 阻止 OEM 频率上限"这一思路的产品化形态（Android 14+ AIDL） | 支持列表不含 MT6993；仅作思路参考 |
| **MTK ALPS 内核树示例** | [techyminati/alps-4.19](https://github.com/techyminati/alps-4.19) | 了解 ALPS 树的结构（`kernel/` + `vendor/` + `device/`） | 4.19 老平台，仅结构参考 |

---

## 三、固件 / 源码镜像站

| 站点 | 链接 | 内容 | 注意 |
|---|---|---|---|
| hello-firmware | [hello-firmware.com](https://hello-firmware.com) | vivo BSP 源码包（`*_vivo_mtk_alps-release-main.bsp-*.tar.gz`，17–24 GB） | 需注册/付费；版本与我们运行的构建不一定一致（`CONFIG_MODVERSIONS=y` 导致跨版本模块不可用） |
| solution-firmware | [solution-firmware.com](https://solution-firmware.com) | PD2502/PD2509（X300/X300 Pro）固件目录 | 同上，需账号 |
| vivo 官方开源门户 | [opensource.vivo.com](https://opensource.vivo.com) | 官方开源代码申请入口 | 需按机型/版本申请，审核后提供 |
| 设备信息库 | [specdeviceinfo](https://specdeviceinfo.com/devices/vivo/v2509a-127401/) | 核对内核串 / 机型对应关系 | 第三方整理，仅作交叉验证 |

---

## 四、文章与手册

| 名称 | 链接 | 用途 | 说明 |
|---|---|---|---|
| **Bilibili ·（补档）vivo 新天玑处理器秒解 BL + root 免费工具教程** | [BV12Kh36dEU7](https://www.bilibili.com/video/BV12Kh36dEU7)｜[短链 b23.tv/eZ6NNXu](https://b23.tv/eZ6NNXu) | **可视化教程**：把"秒解 BL + root"的完整工具链演示了一遍，是本地 `vivo iQOO解锁/` 资料的直接对应物 | 视频形态，非规范；链接可能失效，故同时登记 BV 号与短链 |
| CSDN · OriginOS 7 升级教程 | [原文链接](https://blog.csdn.net/)（按标题检索） | 了解 vivo 升级倒计时、跨版本 `vendor_boot` 兼容等坑 | **仓库不存档全文**（版权），只在本项目文档里转述结论并标注来源 |
| MTK OTA payload 结构参考 | [AOSP update_engine 文档](https://android.googlesource.com/platform/system/update_engine/) | payload v1/v2 布局、签名区位置 | 官方文档，最可靠 |

> 如果上面某个链接失效，请在 Issue 里说明，我们会更新而不是删除记录。

---

## 五、我们自己的产出（供对照，不是参考）

| 文档 | 内容 |
|---|---|
| [`RECORD-19.11-to-29.10-升级实录.md`](RECORD-19.11-to-29.10-升级实录.md) | 一次完整升级的实测 |
| [`PERF-性能上限排查.md`](PERF-性能上限排查.md) | 58% 上限的定位与最终写入口 |
| [`PERF-温控实测-v2.md`](PERF-温控实测-v2.md) | 冷基线扫频与 v3 适配函数 |
| [`RECON-解锁前基线.md`](RECON-解锁前基线.md) | 解锁前该采什么、怎么判 |

---

## 六、本地资料（不在仓库、无公开链接）

以下是研究过程中在**本机**形成的资料。它们不能公开分发（含厂商内容/工具解包/个人信息），
但登记在此，便于复现时知道"去哪里找什么"。

| 本地路径（相对 `~/ai/vivo/`） | 是什么 | 与研究的关系 |
|---|---|---|
| `vivo iQOO解锁/教程/vivo解锁root教程.docx` | 解锁流程教程文档（本地整理版） | **内容源自 @fl_starry / @酷狗贼 / @上之湖水 等人的工作**，经图文/视频教程整理；我们只是整理与存档，不代表原创 |
| `NEBUMTK-static-inspection-20261118/` | NEBUMTK **发行版二进制**的 PyInstaller 解包（`nebumtk_unlock_tools/`、`cryptography/`、`PySide6/`、`workspace/`） | 静态分析 LK 修补动作（`patch:xingc-*`）的依据；**源码在** [`XingChenRS/nebumtk-nut-oss`](https://github.com/XingChenRS/nebumtk-nut-oss)（AGPL-3.0），但该仓库 Releases 为空，手上这份 exe 来自教程资源包 |
| `nebumtk-nut-oss/` | GitHub 公开库 `XingChenRS/nebumtk-nut-oss` 的本地克隆（`.git/config` 的 origin 可查） | 溯源与再分发边界的研究记录；AGPL，仅阅读不引用 |
| `PD2509-partitions-20261207-160705/`、`PD2509-19.11-archive-20261208/`、`PD2509-misc-backup-*` | 本地分区备份（含 `manifest.json`） | 哈希基线的来源（不入库，见 `ASSETS` 文档） |
| `PD2509-29.10-inspect-20261209/` | 29.10 包的解包/检查产物 | 升级前评估的证据 |
| `inspect-systemhelper/`、`inspect-moonbow-v5.5.5/` | 两个 APK 的静态检查产物 | 安全与模块两篇文档的原始材料 |
| `apk/` | 第三方 APK（时光荚、Shark、速琪、KSU 管理器等） | 仅本地留存；仓库不重分发 |

> 这些目录**都不进 git**（`.gitignore` 已覆盖镜像/APK/备份类文件）。

---

## 七、登记口径（为什么有些只写了名字）

会话记录（DSH 本地缓存）只保留**每轮 120 字的大纲摘要**，无法完整还原某次会话里引用过的全部链接。
因此本文件采用两条口径：

1. **能从缓存/文档里确认的**：给完整链接与结论；
2. **只能确认"用过"但链接已不可考的**：写清名称与用途，并标注"链接待补"。

如果你手上有某次会话里引用过的清单，欢迎直接提 Issue 或 PR 补进这张表。
---

## 八、署名与致谢（按贡献性质）

这项工作**不是从零开始的**。本仓库记录的是"验证、修正、工具化"，
而下面这些人是**原始路径的打通者**：

| 贡献者 | 贡献 | 出处 |
|---|---|---|
| **@fl_starry** | 公开了可用于临时提权的 `preload.so`（漏洞适配产物） | 酷安 / 教程资源包 |
| **@酷狗贼** | 同上，共同公开该 `so` | 酷安 / 教程资源包 |
| **@上之湖水** | 提出"秒解 + 临时 root + 加载 KernelSU"的整体思路 | 酷安 / 视频教程 |
| **弹面面** | 酷安图文教程《VIVO X300 临时root教程》，把步骤写成可照做的形式 | [feed/73311873](https://www.coolapk.com/feed/73311873) |
| **Bilibili 教程作者**（补档视频） | 可视化演示整条工具链，降低了理解门槛 | [BV12Kh36dEU7](https://www.bilibili.com/video/BV12Kh36dEU7) |
| **XingChenRS（雾月星辰）** | NEBUMTK 解锁工具（LK 修补），并公开其 AGPL 源码基线 | [nebumtk-nut-oss](https://github.com/XingChenRS/nebumtk-nut-oss) |
| **NebuSec** | CVE-2026-43074 的原始 PoC | [CyberMeowfia](https://github.com/NebuSec/CyberMeowfia) |

### 我们做了什么（与上面区分开）

- 在 19.11 / 29.10 上**逐项复现**并记录失败路径（TimePod 错误 17、自研引擎 proto 错误、`op type 14` 解不开）；
- 修正了教程里对 vivo 定制管理器不适用的部分（包名换成 `me.inkdye.vivoksu`）；
- 把"临时 root → 永久 root"补全（`ksud boot-patch` + 写回 `init_boot`）；
- 用 `lk` 守护解决"升级必丢写权限"的时序问题，并给出 200ms 轮询的实测记录；
- 定位 `perfserv_freq` 的写入语义，做出可回滚的温控分带（含实测数据）；
- 把上述全部整理成可复现的脚本与文档（MIT）。

> 如果上面有归属遗漏或写错，请直接提 Issue —— 我们会改，而不是删。
