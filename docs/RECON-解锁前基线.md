# 解锁前基线：采什么、怎么判、为什么不可再生

解锁前能读到的信息，**解锁后就永久变了**（`flash.locked`、verified boot state、原厂 vbmeta 标记）。
所以第一件事不是刷机，而是**把基线存下来**——它是后面所有判断的证据。

采集脚本：[`scripts/recon.sh`](../scripts/recon.sh)（只读，不需要 root）
样例输出：[`RECON-sample.txt`](RECON-sample.txt)（已完全脱敏）

---

## 1. 怎么采

```bash
adb push scripts/recon.sh /data/local/tmp/
adb shell chmod 755 /data/local/tmp/recon.sh
adb shell sh /data/local/tmp/recon.sh      # 同时写一份到 /sdcard/add-flash-recon.txt
```

**脱敏规则**：序列号 / Android ID 一律输出 `****(len=N)`，不保留任何字符。

### fastboot 变量（另一段，需在 bootloader / fastbootd 下采）

```bash
adb reboot bootloader
fastboot getvar current-slot
fastboot getvar slot-unbootable        # 可能不存在，报错属正常
fastboot getvar max-download-size

# ⚠️ 不要整段保存/上传 `fastboot getvar all`：里面含序列号
```

---

## 2. 字段与阈值

### 2.1 启动状态（最关键）

| 字段 | 取值 | 含义 | 决策 |
|---|---|---|---|
| `flash_locked` | `1` | 已上锁 | 不能写分区；只能走官方渠道 |
| | `0` | 已解锁 | 可写，但**必须同时确认 LK 是补丁版**（否则 INC-001） |
| `verifiedbootstate` | `green` | 完整官方链 | 未改动 |
| | `yellow` | 自签 | 一般出现在自编译内核 |
| | `orange` | 已解锁 | 正常解锁态 |
| | `red` | 校验失败 | 可能有损坏 |
| `vbmeta_device_state` | `locked` / `unlocked` | 与 `flash_locked` 互为印证 | 两者矛盾时要查清楚再动 |
| `slot` | `_a` / `_b` | 当前活动槽 | 升级会写"对槽" |

### 2.2 版本耦合

| 字段 | 说明 | 为什么重要 |
|---|---|---|
| `build_id` | 如 `PD2509B_A_16.0.29.10.W10` | 判断能否用某个包、能否跨版本 |
| `security` | 安全补丁日期 | **低于它就不能降级**（SPL 回滚会被拒） |
| `kernel` | `6.12.58-android16-6-g0a092cc0037a-…` | `vendor_boot` 兼容性；也是内核模块能否加载的前提 |
| `incremental` | 如 `compiler260724175823` | 增量包基线匹配用 |

### 2.3 分区尺寸（用于识别"是不是同一台/同一版"）

| 字段 | 本机实测值 |
|---|---|
| `part_lk_*_bytes` | 16,777,216 |
| `part_init_boot_*_bytes` | 8,388,608 |
| `part_boot_*_bytes` | 100,663,296 |
| `part_vbmeta_*_bytes` | 8,388,608 |
| `part_super_bytes` | 536,870,912 |

尺寸不符 → 不是同一机型/同一版，**不要套用本文档的任何写分区步骤**。

### 2.4 能力探测

| 字段 | 取值 | 含义 |
|---|---|---|
| `su_path` | `/system/bin/su` 或 `(none)` | 是否已有 root |
| `selinux` | `Enforcing` / `Permissive` | permissive 是漏洞利用后的临时态 |
| `perf_node` | `present` / `absent` | `/proc/powerhal_cpu_ctrl/perfserv_freq` 是否存在（`perf` 功能前提） |
| `cpuN_hwmax` / `cpuN_max` | 如 4210000 / 2450000 | 原厂上限是否被压（见性能文档） |

### 2.5 ARB（防回滚等级）

**设备属性通常不暴露**（本机 `ro.boot.arb` 为空）。
ARB 只能从**固件包的元数据**里读（`META-INF` 的 `metadata.pb` / `payload` 头）。

| ARB | 含义 |
|---|---|
| 1 | 允许降级 |
| **2** | **禁止降级**：刷低版本会进入不可启动状态 |

> 本机 19.11 / 28.36 / 29.10 / 30.20 四个包全是 ARB 2 → **只有升级路，没有降级路**。

---

## 3. 基线怎么用

1. **升级前**：存一份（`recon.txt`），记录 `build_id` / `security` / 分区尺寸；
2. **升级后**：再跑一次，逐字段对比——只有 `build_id`、`security`、`incremental` 应该变；
   `part_*_bytes` 变了说明换机型了（或分区表被改），立即停手；
3. **出问题时**：对比 `flash_locked` / `verifiedbootstate` 就能判断"是不是刷坏了解锁态"。

---

## 4. 已知缺口（诚实标注）

- 设备侧读不到 ARB（只能从固件包读）；
- `fastboot getvar` 的具体项随 bootloader 版本变化，部分项不存在；
- 解锁前的 `lk` / `init_boot` 哈希**采不到**（没有 root、没有 fastboot fetch），
  只能从固件包元数据拿到"官方预期值"（见 `docs/ASSETS-本地资产清单与生成方法.md`）。
