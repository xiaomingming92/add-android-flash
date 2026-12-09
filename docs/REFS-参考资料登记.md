# 参考资料登记（酷安 / GitHub / 镜像站 / 文章）

原则：**用了谁的东西，就登记谁**；能链到原文就链原文，不转载全文；
每一条都写清"我们用它验证了什么"和"它的局限"。

最后更新：2026-12-09

---

## 一、酷安（Coolapk）

| 名称 | 链接 | 我们从中确认了什么 | 局限 |
|---|---|---|---|
| AC极光_Official · 保留分区升级的思路 | [coolapk1s 镜像 feed/73163151](https://www.coolapk1s.com/feed/73163151) | ① "假回锁 + 官方包 + 保留 `abl`/`init_boot`"可以保数据保 root；② 改过 `dtbo` 的保留 `dtbo`、改过基带的保留 `modemfw`；③ 时光荚这个工具的存在与用途 | 酷安原帖需登录且会变动，这里用镜像站；内容属经验分享，非技术规范 |

> 我们**没有**采用"保留分区"方案——实测它在 vivo 上会因改写 payload 导致签名丢失（错误码 17），
> 最终改为"官方升级 + 安装期 LK 守护 + 事后补 root"，见 `docs/RECORD-19.11-to-29.10-升级实录.md` §2。

---

## 二、GitHub 开源项目

| 项目 | 链接 | 用途 | 局限 |
|---|---|---|---|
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
