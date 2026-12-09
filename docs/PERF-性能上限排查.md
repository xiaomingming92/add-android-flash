# 性能上限排查（PD2509 / OriginOS 6 · 29.10）

日期：2026-12-09
目的：把"大核被压在 58%~69%"这件事查清楚——它写死在哪、能不能改。

---

## 0. 结论先行

**改配置文件这条路走不通。** CPU 频率上限由 `vivo-vperf-hal`（或更底层）持有，
`/vendor/etc/powerscntbl*.xml` 只是"场景剧本"，不是权威；
直接写 sysfs 会被 HAL 覆盖；这代平台也不再提供 MTK 经典的 `/proc/ppm` 总闸。

---

## 1. 实测数据（默认档，Thermal Status = 0，不热）

```
little  policy0  max 2,100,000 / hwmax 2,700,000   (78%)
medium  policy4  max 2,700,000 / hwmax 3,500,000   (77%)
big     policy7  max 2,900,000 / hwmax 4,210,000   (69%)   ← 曾观测到 2,450,000 (58%)
gpu     sugov_ext 控制（未展开）
Thermal Status: 0 (NONE)   SKIN 37°C   BATTERY 33.5°C
load average 17~21（升级后 dexopt 期间）
```

- CPU 69°C 是 dexopt 造成的；**温控没介入**，纯粹是策略上限。
- 用户判断成立：默认档的行为更像"长续航"，不是"标准性能"。

---

## 2. 四次尝试与结果

| # | 尝试 | 结果 |
|---|---|---|
| 1 | 直接写 `/sys/devices/system/cpu/cpufreq/policy{0,4,7}/scaling_max_freq = 2700000/3500000/4210000` | 写调用成功、无报错，但值不变；20 秒后仍被锁在原值 → HAL 持有 |
| 2 | 找 MTK 经典总闸 `/proc/ppm/policy/hard_userlimit_max_cpu_freq` | **不存在**（该平台已改用 vivo 自己的 vperf 栈） |
| 3 | 改 `/vendor/etc/powerscntbl.xml` + `powerscntbl_PD2509.xml`（84 处 `PERF_RES_CPUFREQ_MAX_CLUSTER_*` 全抬到 hwmax），`mount --bind` 覆盖，重启 | 绑定生效、服务 running，但重启后 caps 仍是 **2.1 / 2.7 / 2.9**，没有变化 |
| 4 | 在 `/vendor/etc/vperf/*.xml`、`/vendor/etc/thermal/*.conf` 里搜明文频率上限 | 无命中 → 限制不在这层配置里 |

> 期间还观察到：`setprop ctl.restart vivoperfservice` 失败（属性被拒），说明 perf 栈受 SELinux 保护。

---

## 3. 架构判断（为什么改不动）

```
App / 场景变化
   ↓
vivo-vperf-hal  ←── 读场景表(powerscntbl*.xml)只是"参考"，真正下发走 HAL 自己的策略
   ↓
thermald / thermal_core  ←── 只在温度超阈值时降档（当前 Status=0）
   ↓
内核 cpufreq (sugov_ext)  ←── scaling_max_freq 被 HAL 持有，用户态写被覆盖
```

也就是说：**场景表决定"什么场景申请多高"，但 HAL 有最终裁决权**；
把表里的上限抬高，HAL 仍按自己的额度下发。

---

## 4. 真要解锁，只有两条路（都不推荐）

| 路线 | 做法 | 风险 |
|---|---|---|
| Hook HAL | LSPosed / 内核 hook 拦 `PERF_RES_CPUFREQ_MAX_CLUSTER_*` | 工程量大；容易架空温控；OTA 后失效 |
| 自编译内核 | 替换 cpufreq/thermal 策略 | MTK 平台基本不现实；引入更大变砖面 |

**替代方案（推荐）**：默认档 + boost 的调度响应已经够日常；
真正想"跑满"就改善散热（背夹/风扇），让 thermald 的降档点后移——
比改策略立竿见影，且没有过热/变砖风险。

---

## 5. 本次操作已回滚

```
/data/adb/post-fs-data.d/99-perf-caps.sh   已删除
powerscntbl bind 挂载                       0 条
policy7 max                                 2,900,000（原厂值）
su -c id                                    uid=0 / u:r:ksu:s0（正常）
```

> 若将来仍想再试：改表 + bind + 重启**不会**改上限（已证），不要重复。

---

## 6. 第二轮排查：把"内核层"也挖了一遍（2026-12-09 追加）

目标：既然起点就是 2.45G（58%），能不能把起点本身抬到 4.21G。

| # | 尝试 | 结果 |
|---|---|---|
| 5 | 停掉 `vivo-vperf-hal-1-0` + `vendor.vivoperfservice`，再写 `policy7/scaling_max_freq = 3500000` | `rc=0`，但**立刻读回 2450000**，3 秒后仍是 2450000 → 写入被内核夹回 |
| 6 | 读 `/proc/mtk_freq_qos/freq_req_tbl`、`max_freq_req` | 各驱动（drm / wlan / touch_boost / vivo_rsc）的请求里，最大约束是 `-1` 或 `INT_MAX`，**没有一条把大核压到 2.45G** |
| 7 | 列 `/sys/class/thermal/cooling_device*` | 只有 5 个：`apu_cooler`、`flashlight_cooler`×2、`lcd-backlight`、`wifi-cooler` —— **没有 CPU cooler**，所以不是 thermal cooling 压的 |
| 8 | 看 `/vendor/etc/thermal/thermal_policy_00.conf` | 内容是**混淆过的**（`[qqomh$f!'pf_`、`#!Ki$ukyujnfpwA%_l 5 ujlw...`），不是明文，无法直接改 |
| 9 | 检查 `scaling_available_frequencies` | 最高档包含 4.21G，`cpuinfo_max_freq = 4210000` → 硬件和 OPP 表都支持，是策略层不让用 |

**结论升级**：58% 不是"配置"、不是"HAL"、不是"thermal cooling"，
而是**内核里（`sugov_ext` / `vivo_rsc` 私有逻辑）的硬上限**，用户态没有任何暴露的写入口。
`scaling_max_freq` 写入 rc=0 却读回原值，是最直接的证据：内核 store 接受了、policy 层否了。

唯一能真正改上限的路径只有**内核模块 / 自编译内核**：
需要 6.12.58-android16 的内核源码与工具链，且要绕过模块签名验证。
这已经不是"改配置"，而是一个内核开发项目，风险是 panic / 变砖 / OTA 后失效。

---

## 7. 给未来的提示

- 判断"是否被温控"看 `dumpsys thermalservice` 的 `Thermal Status`，不要看 CPU 温度绝对值（69°C 在 MTK 上很常见）。
- 判断"是否被策略"看 `scaling_max_freq` 与 `cpuinfo_max_freq` 的比值。
- 别用 `scaling_max_freq` 写入来验证——写成功不等于生效。

---

## 8. 最终方案：已实现满频解锁（2026-12-09 晚）

### 8.1 真正的写入口

```
/proc/powerhal_cpu_ctrl/perfserv_freq
```

内容是**每核 min/max 对**（读 16 个数），写入格式是 **`<cpu> <min> <max>` 三元组**：

```sh
echo "0 1500000 2700000" > /proc/powerhal_cpu_ctrl/perfserv_freq   # 小核
echo "4 2000000 3500000" > /proc/powerhal_cpu_ctrl/perfserv_freq   # 中核
echo "7 300000 4210000" > /proc/powerhal_cpu_ctrl/perfserv_freq   # 大核
```

**逐条写才生效**（一次写多组时后面的会被夹回），写完 `scaling_max_freq` 立刻变成
`2700000 / 3500000 / 4210000`，并且 `scaling_cur_freq` 真的跑满。

验证过的证据：

```
写前: cap7 = 2450000
写后: cap7 = 4210000   cur7 = 4210000
QoS : powerhal_cpu_ctrl 的请求从 2,500,000 → 4,210,000
```

### 8.2 为什么之前全都失败

- 写 `scaling_max_freq`：被 `powerhal_cpu_ctrl` 的 freq QoS 夹回（QoS 取最小值）
- 停 HAL：模块被 `mtk_fpsgo_v8` / `scheduler` 引用，rmmod 失败
- 改 XML / thermal conf：不是这层的权威，且 thermal conf 是混淆文件
- **正确姿势是"让 powerhal_cpu_ctrl 自己改请求"** —— 就是写它的 `perfserv_freq`

### 8.3 行为模型（重要）

| 层 | 正确行为 |
|---|---|
| 上限 ceiling | 常态 = 硬件满频（2.70/3.50/4.21），这是"能力" |
| 当前频率 | governor + 温控动态决定：息屏降到 0.6G、热了降频，都是正常的 |
| 温控 | 只在热时**动态**降频，不该把上限永久改成 69% |

因此 keeper 脚本（`scripts/power-unlock.sh`）的策略是：

- Thermal Status ≤ 1 → 把上限拉满（恢复"能力"）
- Thermal Status ≥ 2 → **不跟温控抢**，让系统自己降频
- 息屏由 powerhal 自己降到 0.6G（省电，不动它）

### 8.4 实测（满频状态下压 3 分钟）

| 时间 | 事件 |
|---|---|
| 0s | 2.70 / 3.50 / 4.21，thermal 0 |
| 51s | thermal 1（HAL 开始降，keeper 若硬抢会拉锯） |
| 70s | thermal 2 |
| 156s | thermal 3（继续抢就会到 CRITICAL/关机） |

结论：**上限 100% 已达成；但持续满载 2 分钟后温度必然顶上来**——
这时候应该让温控降频，而不是继续抢。这正是 8.3 的策略。

### 8.5 开关

```sh
# 关闭（下次开机不生效；当前进程 10 秒内退出）
touch /data/adb/power-unlock.off

# 恢复
rm /data/adb/power-unlock.off
```

脚本位置：`/data/adb/service.d/99-power-unlock.sh`（KSU 开机自启）
日志：`/data/adb/power-unlock.log`

### 8.6 未解决 / 已知

- 热起来（thermal ≥ 2）后，HAL 的降档会盖过我们的 userlimit，直到温度回落到 1 以下；
  这是刻意保留的（否则就是拆热保护）。
- 息屏时 caps 显示 0.6/1.2/1.9G，是 powerhal 省电策略，不是失败。
- 每次开机后 keeper 需要几秒才生效。

---

## 9. 温控档位覆写（v2，2026-12-09 晚）

不满足于"恢复上限"，进一步**接管温控曲线**：按系统 Thermal Status 分档，用自定义值替换厂商的一刀切。

### 9.1 档位表（`/data/adb/power-policy.conf`，可改）

| 档位 | 大核 | 中核 | 小核 | 大核/hwmax |
|---|---|---|---|---|
| T0 | 4,210,000 | 3,500,000 | 2,700,000 | 100% |
| T1 | 3,800,000 | 3,300,000 | 2,500,000 | 90% |
| T2 | 3,200,000 | 3,000,000 | 2,200,000 | 76% |
| T3 | 2,600,000 | 2,600,000 | 1,900,000 | 62% |
| T4 | 2,000,000 | 2,200,000 | 1,800,000 | 47% |
| T5 | 1,600,000 | 1,800,000 | 1,500,000 | 38% |
| T6 | 1,200,000 | 1,400,000 | 1,200,000 | 28% |

原厂对比：T1 就把大核砍到 2.15G（51%），我们 T1 保留 3.8G（90%）。

### 9.2 实测切档（4 分钟满载，2026-12-09）

```
12:23:47  T0  skin=36C  status=0  -> 4210/3500/2700
12:26:39  T1  skin=38C  status=1  -> 3800/3300/2500
12:26:56  T2  skin=40C  status=2  -> 3200/3000/2200
12:27:50  T3  skin=43C  status=3  -> 2600/2600/1900
```

- 迟滞 `HOLD=2`（连续 2 次采样一致才切），实测没有抖动；
- 安全线 `SAFE_SKIN=50C` 期间未触发；
- 外壳温度用 `tz_shell`（本机 `vtskin*` 返回 `No data available`，不能用）。

### 9.3 已知限制

- 我们的写和 HAL 的写共用一个 freq QoS 请求（最后写入者赢），所以 caps 会在
  "我们的档位值" 和 "HAL 的档位值" 之间交替——有效上限介于两者之间，偏向我们。
- 想更彻底：缩短写周期（2s → 1s）或停掉 HAL（不推荐，会影响其他调度）。
- 息屏时 powerhal 仍会降到 0.6G，这是省电，正常。
