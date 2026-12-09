# 月虹一键隐藏模块 v5.5.5（`YH_YC`）解读

日期：2026-12-09
文件：`vivo\vivo iQOO解锁\模块\月虹一键隐藏模块-v5.5.5-正式版.zip`（736,389 B）
静态取证：`vivo\inspect-moonbow-v5.5.5\`（已解包；WebUI 已反混淆，**全程未安装、未运行**）

---

## 1. 一句话

**这是一套"反 root 检测"套件**：Magisk / KernelSU / APatch 通用模块，装完挂一个常驻守护进程
`yhyc`，用 WebUI 面板选择"要对哪些 App 隐藏"、伪装 BL/vbmeta 状态、清理痕迹、顺带关掉开发者选项。
核心逻辑全在加壳二进制里，**无法静态审计**。

## 2. 包结构

| 文件 | 大小 | 作用 |
|---|---|---|
| `module.prop` | 193 B | `id=YH_YC`、`v5.5.5`(555)、作者"酷安@月虹yh"；描述自述支持 kernel / APatch / Magisk 全分支 + 越狱/免解等特殊 root |
| `customize.sh` | 596 B | **安装即执行** `yhyc`（`/data/adb/modules_update/YH_YC/yhyc`），成功才算装完 |
| `service.sh` | 421 B | 开机 `while true` 守护：`pgrep -f "[y]hyc --yhyc"`，不在就 `./yhyc --yhyc &`，5 秒一轮 |
| `yhyc` | 708,568 B | **aarch64 ELF，UPX 5.20 打包**，无节头（`shnum=0`），熵 8.0 —— 真正的实现都在这里 |
| `webroot/index.html` | 34,128 B | WebUI 面板（自定义 LZ + base64 混淆，已还原成 65,280 字符），通过 `ksu.exec` 调 `yhyc` 子命令 |
| `META-INF/...` | — | 标准 Magisk 安装脚本（`install_module`） |

数据/配置路径（WebUI 里写死的）：

```
/data/adb/modules/YH_YC          模块本体
/data/adb/YH/YH_YC               配置与运行数据（conf/config.prop、pkg/QT_packages.txt）
```

## 3. 三条运行链路

```
① 安装：customize.sh → 跑一次 yhyc（初始化 + 自检 + 生成 conf/pkg）
② 开机：service.sh → 常驻 ./yhyc --yhyc（守护进程，真正干活的）
③ 面板：WebUI（KSU 里打开）→ ksu.exec / su -c sh → yhyc --xxx 子命令 → 写入配置 → 守护进程生效
```

`service.sh` 用 `[y]hyc` 这种写法是为了让 `pgrep` 不匹配到自己，属于常见守护套路。

## 4. `yhyc` 的命令面（从 WebUI 反解，全部为实测得到的原始命令模板）

| 子命令 | 含义（按命名与界面文案推断） |
|---|---|
| `--status` / `--version-status` | 主进程状态 / 版本状态（面板"主进程运行正常"就靠它） |
| `--yhyc` | 常驻守护进程 |
| `--fxbm <pkgfile>` | **下发隐藏清单**（`pkg/QT_packages.txt`，面板"配置隐藏应用"） |
| `--bl` / `--zdbl [on\|off]` | 伪装/同步 **BL 锁状态**（bootloader lock） |
| `--gbkfq` / `--zdgbkfq [on\|off]` | **关闭开发者选项/调试**，可设开机自动关 |
| `--yxmy` / `--zdyxmy [on\|off]` | "获取有效密钥"，可设自动获取（**具体是什么密钥，脚本层看不出来**） |
| `--suspz` | 配合"过检测软重启"（suspend zygote 一类） |
| `--reload` | 重载模块 |
| `--fix-lsp` | 处理 LSPosed 痕迹/检测 |
| `--fix-tmp` | 处理 `/data/local/tmp` 痕迹 |
| `--risk-preview` / `--risk-clean <paths>` | 风险文件扫描 / 删除（面板"删除风险文件"，需人工确认路径） |
| `--mt-config` | 面板里的 MT/配置项联动 |
| `--update-modules` | 更新模块 |
| `--magisk-root-grant <pkg>` | 给指定包授予 root（Magisk 侧） |
| `--ycyylb` | 一键应用列表（"一键"类操作） |

属性伪装（面板"哈希值设置"直接落到这里）：

```sh
resetprop ro.boot.vbmeta.digest <自定义哈希> \
  || /data/adb/ksu/bin/resetprop ro.boot.vbmeta.digest <自定义哈希>
```

即：**改 `ro.boot.vbmeta.digest` 这类只读属性**，让"已解锁/未通过验证"在 App 眼里变成"原厂、已验证"。
`hashPath` 里存自定义哈希，面板支持"写入/清除/属性重置"。

## 5. 功能清单（WebUI 文案归纳）

1. **按应用隐藏**：扫描已安装应用 → 勾选/自定义包名 → 下发清单（"配置隐藏应用""固定白名单"）
2. **状态伪装**：BL 状态、vbmeta digest 哈希、属性重置
3. **痕迹清理**：风险路径扫描+删除、`/data/local/tmp` 修复、LSPosed 修复
4. **调试面收敛**：关闭开发者选项/USB 调试，可开机自动关
5. **"有效密钥"获取**（自动/手动），语义未明
6. **维护**：版本检查/更新、重载模块、软重启过检测、给应用授 root

配套硬编码依赖：`io.github.a13e300.ksuwebui`（KSU WebUI 管理器）—— 没这个，面板打不开。

## 6. 静态审计的边界

- `yhyc` 是 **UPX 5.20** 加壳的 aarch64 ELF：`$Info` 段、两段 PT_LOAD 同偏移、payload 熵 8.0、无符号表。
  本机无 `upx`、shell 无外网，**无法解包**，所以"它到底怎么隐藏（mount 命名空间 / ptrace / 注入 / 内核钩子）"没法自证。
- UPX 在这类模块里很常见（躲特征扫描），但它同时意味着：**它在 root 权限下做什么，你只能信作者**。
- 面板 HTML 反而是可还原的（自定义 LZ 编码），已还原到 `webroot_decoded.html`；里面没有外链脚本，
  只有一个官网 `https://yhyun.asia` 和 `cdnjs` 的图标字体。

## 7. 对本项目（PD2509 19.11 + vivo-KSU）的影响

| 项 | 影响 |
|---|---|
| **关调试** | ★★★ 它的 `--gbkfq` 会关开发者选项/USB 调试，而且能设"开机自动关闭"。我们的 `flash-root.py`、`pd2509-backup.ps1`、`pd2509-ota-guard.ps1` **全部依赖 adb**。装它之前必须把这个开关关掉，否则升级/备份链路直接失联 |
| **删 /data/local/tmp** | ★★ `--risk-clean` / `--fix-tmp` 会清 tmp；我们往里面推过 payload、临时镜像。升级当天别让它扫 |
| **面板可用性** | ★ 面板依赖 KSU WebUI（`io.github.a13e300.ksuwebui`）；vivo 定制 KSU（`me.inkdye.vivoksu`）是否带 WebUI 能力未验证 → 可能只能命令行用 |
| **和 07 通知压制** | 机制不同（我们是 `service.d` 里 snooze 通知），一般不冲突；但两者都动 props/通知时要复测 |
| **29.10 升级** | 模块在 `/data/adb/modules`（data 分区），**清数据就没了**；systemless 不改 lk/system，所以不干扰"保留 lk 升级" |
| **"系统空间数据被损坏"告警** | 它伪装 vbmeta 是为了过 App 检测，不一定能让 vivo 那个守护闭嘴；那个用 07 的 snooze 更直接 |

## 8. 建议

1. **现在别装**（至少在 29.10 升级收尾前）。它会关调试、清 tmp，正好卡在我们 adb 工作流的脖子上。
2. 真要用：先装 `io.github.a13e300.ksuwebui`，进面板把"自动关闭调试"设 off，再逐个开功能；
   `风险文件` 用 `--risk-preview` 先看清单再删。
3. 它的价值场景是"银行/游戏/Play Integrity 检测"；如果只是想去掉 vivo 那条"系统空间数据被损坏"通知，
   用 `kit\07-suppress-vivo-notice\` 就够，没必要上这套。
4. 想审计它，唯一现实路径是找台备用机装上去跑（或找作者要源码）——静态这条路到头了。
