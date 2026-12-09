# SystemHelper（`com.mobiletools.systemhelper`）实测与处置

日期：2026-12-09
设备：PD2509 / 19.11 / 已解锁 + KSU
取证：`vivo\inspect-systemhelper\`（dumpsys、alarm、ps、拉下来的 APK）

---

## 1. 它是什么

**运营商（联通）终端自注册 / OMA-DM 组件**，被厂商预置进国行系统：

- 静态审计：[LING71671/systemhelper-privapp-audit](https://github.com/LING71671/systemhelper-privapp-audit) —— "用于运营商终端自注册和网络质量采集，安装在系统特权目录"
- 上报行为：[chokoketsu/SystemHelper-Remover](https://github.com/chokoketsu/SystemHelper-Remover) —— 无图标、不在应用列表、开机自启、定期唤醒，往 `http://dm.wo.com.cn:18080/register` 发明文 HTTP
- 更大攻击面：[ivankwanpn/slate](https://github.com/ivankwanpn/slate) —— 它对外开一个**没有权限保护的 Binder 服务**，任何 App 都能连上并改写上报地址
- 免 root 清理参考：[Eynnzerr/TelemetryCleaner](https://github.com/Eynnzerr/TelemetryCleaner)；社区反馈"vivo 主空间卸不掉"

## 2. 本机实测（2026-12-09）

```
包名/版本   com.mobiletools.systemhelper  3.0.1-20250515 (31)
路径        /system/app/SystemHelper/SystemHelper.apk   （system 分区）
签名/属性   flags=[SYSTEM HAS_CODE]  SELinux u:r:platform_app:s0  → **平台签名**
隐藏状态    vHidden=1（应用列表里不可见）  enabled=1
运行        PID 8624  u0_a146
自启        OnBootReceiver（mPriority=2147483647，最高优先级）
            + SIMStateReceiver / ConnectStateReceiver
定时唤醒    闹钟 tag：GetSignalInfoReceiver、SignalInfoRegisterReceiver、
            AppInfoRegisterReceiver、ScheduleRegisterReceiver
Binder      com.mobiletools.systemhelper.service.IRegisterHelperService（无权限保护）
```

**已授予的权限（全部 granted）**

| 权限 | 意味着 |
|---|---|
| `READ_PRIVILEGED_PHONE_STATE` | 普通 App 拿不到的 IMEI/IMSI/ICCID |
| `READ_PRECISE_PHONE_STATE` | 精确通话/网络状态 |
| `ACCESS_FINE_LOCATION` + `ACCESS_BACKGROUND_LOCATION` | 定位，且后台可用 |
| `PACKAGE_USAGE_STATS` | 每个应用的使用时长/流量 |
| `QUERY_ALL_PACKAGES` | 枚举已装应用 |
| `SCHEDULE_EXACT_ALARM` / `RECEIVE_BOOT_COMPLETED` | 精确定时唤醒 + 开机自启 |
| `CHANGE_WIFI_STATE` / `ACCESS_NETWORK_STATE` / `READ_EXTERNAL_STORAGE` | 网络与存储 |

**上报端点（APK 内字符串，共 24 个 URL）**

```
http://dm.wo.com.cn:18080/register          ← 联通 DM 注册/上报，明文 HTTP
http://%s/%s                                ← 主机名可被参数替换（Binder 可改写）
loc.map.baidu.com / ofloc.map.baidu.com / itsdata.map.baidu.com /
api.map.baidu.com / parking.baidu.com …     ← 内置百度定位 SDK（liblocSDK8b.so、libindoor.so，10 个域名）
```

字符串里同时出现 `imei / imsi / iccid / mcc / mnc / traffic / usage / upload / register`，与社区分析的采集清单一致。

## 3. 为什么这层"最粗暴"

1. 有 APK、有进程、有网络权限，但**看不见**（`vHidden=1`，无桌面图标、包名列表里也查不到）；
2. 平台签名 + system 分区 → 常规卸载/停用手段基本失效；
3. 开机即起、闹钟定时唤醒，采集信号/基站 + **应用列表**；
4. 上报走**明文 HTTP**；
5. 还留了一个**无权限保护的 Binder 服务** —— 设备上任何 App 都能 bind 它并改上报地址，这已经不只是隐私问题，是攻击面。

## 4. 处置方案（按风险从低到高）

| 方案 | 做法 | 代价 | 可逆 |
|---|---|---|---|
| **A. 断网**（推荐先做） | `iptables -I OUTPUT -m owner --uid-owner 10146 -j REJECT`（root）；或 hosts 把 `dm.wo.com.cn` 与百度定位域名指到 127.0.0.1 | 采集还在，但数据出不去；需每次开机重放（放 service.d 脚本） | ✅ 删规则即恢复 |
| **B. 冻住** | `pm disable-user --user 0 com.mobiletools.systemhelper`（platform_app 可能被 vivo 保护，失败就 `su -c pm disable …`） | 该包完全不跑；可能影响运营商侧自注册 | ✅ `pm enable` |
| **C. 收权限** | revoke 定位/存储/使用情况；`PRIVILEGED_PHONE_STATE` 属 priv 权限，revoke 不掉 | 只能削弱，不能除根 | ✅ |
| **D. systemless 覆盖** | KSU 模块里放一个空 `system/app/SystemHelper/SystemHelper.apk` 覆盖 | 彻底，但可能让 PackageManager/系统服务报错 | ⚠️ 需重启验证 |
| **E. 改 system.img 删除** | 解包删 APK 重刷 | 一劳永逸 | ❌ 不可逆，且影响官方 OTA 校验 |

**风险提示**：社区一致认为它只做自注册与网络质量采集，删/冻一般不影响信号、上网、VoLTE；
但运营商侧的"一键登录/流量校准"可能受影响；vivo 的官方性校验是否会因此报错，未验证。

## 5. 建议

1. 先做 **A + B**（都可逆），观察 3–5 天：信号、通话、上网、运营商相关功能是否正常。
2. **不要在 29.10 升级前动 D/E**：升级/清数据期间系统服务异常会干扰判断。
3. 升级到 29.10 后它大概率还在（`/system/app` 会随包更新）—— 到时候重放 A+B 脚本即可。

---

## 6. 同目录/同族组件甄别（2026-12-09 追加）

方法：按"安装目录 + 权限面 + APK 内域名"三路交叉，而不是只按包名关键字扫（上一版只按包名扫，漏了 `devicereg`）。

| 目录 | 包名 / 版本 | 性质 | 判定 |
|---|---|---|---|
| `/system/app/DeviceReg` | **`com.vivo.devicereg` 5.4.0.0** | **移动 + 电信 DM 自注册**（一包双实现）。域名：`zzhc.vnet.cn`（电信）、`auc.fxltsbl.com`（移动，photoReg 实名）、`vcodevisual.vivo.xyz`；字符串 `cmcc`×234 / `ctcc`×15。权限含 `READ_PRIVILEGED_PHONE_STATE`、`WRITE_SECURE_SETTINGS`、`WRITE_APN_SETTINGS`、`MOUNT_UNMOUNT_FILESYSTEMS`、`PACKAGE_USAGE_STATS`。**正在运行** | ★★★ 处理对象 |
| `/system/app/VivoMobileService` | `com.vivo.vms` 1.0.0.79 | **vivo 自家标识/埋点服务**：`identifier-api.vivo.com.cn/api/vms/submit.do`、`unified-id-api.vivo.com.cn/id/vaid`（广告标识）、`moni-*.stsdk.vivo.com.cn/client/upload/report*`（埋点×4）、`tdc.vivo.com.cn`、`vmd.vivo.com.cn/api/tkdist`。**以 system uid(1000) 运行 + PERSISTENT**（杀不掉） | ★★ 遥测，但删不得；只能断网或不动 |
| `/system/app/softsimclient` | `com.android.vendors.bridge.softsim` | AOSP 软 SIM 桥，57 KB，**无任何 URL** | 保留 |
| `/system/app/SimAppDialog` | `com.android.simappdialog` | AOSP SIM 应用弹窗 | 保留 |
| `/system/app/CarrierDefaultApp` | `com.android.carrierdefaultapp` | AOSP 运营商默认动作（APN/免流回退），删了可能真影响上网 | 保留 |
| `/system/custom/app/iRoamingService` | `com.mobile.cos.iroaming` 1.0.55 | vivo 国际漫游服务，只连 `*.vivo.com.cn/vivoglobal.com` 的 token 接口 | 功能件，不动 |
| `/data/app/...` | `com.mobile.iroaming` 7.3.9.1 | 漫游 App（可更新的系统件） | 功能件，不动 |
| `/system/app/SystemHelper` | `com.mobiletools.systemhelper` 3.0.1 | 联通 OMA-DM（见 §1–2） | ✅ 已 `pm uninstall --user 0` |

**两个重要区分**：

1. **运营商 DM（可删/可断）** vs **厂商遥测（删不得）**：`devicereg` 属前者；`com.vivo.vms` 属后者，
   它是 `PERSISTENT` + system uid，属于"第 2 层"，只能按 uid 断网而不能删。
2. `com.vivo.devicereg` 与 `SystemHelper` 不同：它还承担移动/电信的**实名核验（photoReg）与 APN 下发**，
   删掉可能影响开卡、补卡、定向流量、彩信 APN —— 必须先想好回滚。

**关于"冻结重启就恢复"**：`pm disable-user` 只是 PackageManager 里的用户态标记，vivo 有开机自愈/保护逻辑会把它改回来。
要做成"重启也生效"的，只有两条路：① `pm uninstall --user 0`（更彻底，但同样可能被自愈）；
② **内核层按 uid 阻断出站**（KSU 模块，开机即生效、不受 PackageManager 影响），参考
[carrier-dm-blocker](https://github.com/zhang010416/carrier-dm-blocker) 的做法。

---

## 7. 处置结果（2026-12-09 实测，两轮重启验证）

### 7.1 `pm uninstall --user 0` 会被自愈

```
卸载后:  installed=false  ceDataInode=-1  无进程
重启后:  installed=true   ceDataInode=6035  PID 7479 又起来
对照:    systemhelper installed=false  ✅ 没被恢复
```

关键细节：`firstInstallTime` 没变（仍是 12-08 18:49:53）⇒ vivo **没有重装 APK**，
只是开机把"用户已卸载"的标记重置了（等价于 `install-existing`）。所以 PMS 层手段对它无效。

### 7.2 内核 uid 阻断（已落地）

`kit\09-dm-guard\91-vivo-dm-guard.sh` → `/data/adb/service.d/`，开机由 KSU 执行：

```
1) 解析 uid（pm list packages -U -u）→ 给 10101 / 10146 加 IPv4+IPv6 REJECT
2) 对两个包各做一次 pm uninstall --user 0
3) 每 60 秒自愈（netd 刷新会丢规则）
```

第二轮重启后的实测日志：

```
08:36:36 guard start (uid=0)
08:36:37 block uid=10101 pkg=com.vivo.devicereg
08:36:37 block uid=10146 pkg=com.mobiletools.systemhelper

-A OUTPUT -m owner --uid-owner 10146 -j REJECT
-A OUTPUT -m owner --uid-owner 10101 -j REJECT
（IPv6 同两条）
devicereg / systemhelper: installed=false，无进程，缩略图为 vHidden=1
SIM: LOADED / NR_SA 正常
```

> 第一轮重启暴露过一个 bug：`pm list packages` 不带 `-u` 时，已卸载的包不返回 uid → 规则静默不加。
> 已修成 `-U -u` 并把顺序改成"先加规则、再卸载"。

**结论**：`devicereg` 与 `systemhelper` 现在处于"卸不掉也会被自愈，但自愈回来也出不了网"的状态；
`com.vivo.vms`（uid 1000）与 `com.mobile.cos.iroaming`（uid 1000）**未处理**——按 uid 断会连累整个 system。
