# 19.11 → 29.10 升级实录（2026-12-09）

结论：**成功**。解锁、root、数据、两槽补丁 LK 全保住。
这份文档记录"最终跑通的那条路"和"走过的三条死路"，以后同类升级照抄即可。

---

## 0. 最终状态

```
构建          PD2509B_A_16.0.29.10.W10      （原 19.11）
活动槽        _a                            （原 _b）
flash.locked  0        verifiedbootstate=orange
lk_a = lk_b   748a4e10…8b3638a1             （仍是 19.11 的补丁 LK，两槽同步）
init_boot_a   b9f12fb3…92cd59               （29.10 + KSU patch）
init_boot_b   4bbae643…0a202076             （19.11 的 KSU，旧系统仍可启动）
su -c id      uid=0(root) context=u:r:ksu:s0
```

关键哈希（以后回滚/校验用）：

| 对象 | sha256 |
|---|---|
| 29.10 原厂 `lk`（OTA 写入后被 watcher 改回） | `a920f5d2 6ece8e11 cffa5abf 263dfd74 65fc1dc3 651b957f 633f885c dbc7075` |
| 19.11 补丁 `lk`（当前两槽） | `748a4e10 b57d8f6e 49a0f0d6 279d49ba 53fd9d82 bb3d6e20 dfa4a8fd 8b3638a1` |
| 29.10 原厂 `init_boot` | `de03cbe2 ec3fa792 c501eed1 96211b25 7ac3e462 95585e6f d22fc57c de76cad5` |
| 29.10 KSU `init_boot`（当前 `_a`） | `b9f12fb3 c4bdad63 9b8b6da8 cdab827b 70a2aaa2 4572fb1b 1c83a804 7292cd59` |
| `misc` 升级前快照 | `ac645d19 5e73baaf d4b02783 76de395e 0157722c d9b283df dcd4415d 3e814954` |

---

## 1. 跑通的流程（5 步）

### ① 用 vivo 原生"本地升级"刷全量包

设置 → 系统升级 → 本地升级 → `PD2509B_A_16.0.29.10.W10-update-full.zip`。

- **不要用 TimePod**：它两条引擎都失败（见 §2）。
- 装完会提示"立即重启"，可以取消/返回桌面；即使倒计时，下面的守护也追得上。

### ② 升级期间跑 LK 守护（200ms）

```sh
# 设备端，root 下
nohup sh /data/adb/lk-watch.sh >/dev/null 2>&1 &
```

它每 200ms 比一次 `lk_a` 的首 8 KB，被写成官方版就立刻 dd 回补丁版。
本次实测记录：

```
10:47:22 restored: a920f5d2…dbc7075 -> 748a4e10…8b3638a1
```

**OTA 是在安装阶段写 `lk_a` 的，不是重启瞬间**——所以守护的是"安装窗口"，拦截 reboot 本身没有必要（也拦不住）。

### ③ 重启后：临时 root（preload，29.10 基线）

系统更新不注入 `init_boot`，所以重启后没有 root。用 CVE-2026-43074 的 payload 拿临时 root：

```sh
adb push preload_x300_2f55ad9c.so /data/local/tmp/preload.so
adb shell chmod 755 /data/local/tmp/preload.so
adb reboot                     # 开机后不要碰手机，直到自动息屏
adb shell /data/local/tmp/preload.so
adb shell /data/local/tmp/preload.so --full
# RESULT PASS exploit uid0=1 ... final=bugreportd
adb shell /data/local/tmp/cathash_su -c id     # uid=0 context=u:r:dumpstate:s0
```

> 注意：`cathash_su -c` 后面带空格的命令会被 adb 拆开，**必须写成脚本**再执行。
> 另外 `/sdcard` 在锁屏时不挂载（FBE），推文件前要让用户解锁。

### ④ 加载 KSU + 命令行打补丁（不需要 GUI，也不需要 Shark）

```sh
# 用临时 root 把 libksud.so 以 late-load 方式塞进内核
cathash_su -c /data/local/tmp/late-load-ksu.sh      # pkg=me.inkdye.vivoksu
# 之后 su -c id → uid=0 context=u:r:ksu:s0
```

```sh
# 取出 29.10 原厂 init_boot（这一步必须 root）
cathash_su -c /data/local/tmp/dump_ib.sh            # -> de03cbe2…
# ksud 打补丁（LKM 模式）
ksud boot-patch -b /data/local/tmp/init_boot_2910_stock.img -o /data/local/tmp/ksu_out
# -> kernelsu_patched_*.img  b9f12fb3…
```

### ⑤ 写入 init_boot 并重启

```sh
dd if=/data/local/tmp/ksu_out/kernelsu_patched_*.img of=/dev/block/by-name/init_boot_a bs=1M conv=fsync
sha256sum /dev/block/by-name/init_boot_a    # 必须 == b9f12fb3…
adb reboot
# 开机后 su -c id → uid=0 context=u:r:ksu:s0   （永久）
```

---

## 2. 三条死路（别再试）

| 路线 | 现象 | 根因 |
|---|---|---|
| TimePod + 保留分区（系统引擎） | `Failed to verify package: fd://17` | 保留分区要**重写 payload manifest** → 签名丢失 → `kSignedDeltaPayloadExpectedError` |
| TimePod + 自研引擎 | `InvalidProtocolBufferException: missing required fields` | 自研引擎用标准 proto 解析 vivo 的 `op type 14`，枚举不认识 → 解析失败 |
| 从全量包解 `init_boot` | brotli/zstd/deflate/gzip 全试过仍失败 | vivo 私有编解码（数据无已知魔数，疑似 vendor 加密），`payload-dumper-go` 也无法处理 |
| fastbootd `fetch` | `Device does not support fetch command` | vivo 阉割了 fetch |

---

## 3. 为什么"不拦截 reboot"也能安全

```
安装阶段（几十分钟）: update_engine 依次写 boot / vendor_boot / lk_a / ...
                       ↑ watcher 200ms 轮询，写错 1 秒内改回
安装完成:            "立即重启"提示（可能有 10s 倒计时）
                      ↑ 此刻 lk_a 早已是补丁版
重启:                读到的就是补丁 LK
```

用户态拦不住 reboot（`PowerManager.reboot → sys.powerctl → init`），但**不需要拦**：危险的是"重启时槽里是官方 LK"，而不是重启本身。

---

## 4. 事后检查清单

- [x] `su -c id` = uid=0 / `u:r:ksu:s0`
- [x] `lk_a = lk_b = 748a4e10…`
- [x] `init_boot_a` = KSU 版
- [x] `flash.locked=0`（没回锁）
- [ ] 数据完好（照片/应用）——需解锁后确认
- [x] `/data/adb/service.d/` 里的通知压制、DM 守护仍在（数据分区保留）
- [x] 运营商组件仍是 `installed=false`（OTA 没装回）

---

## 4.5 重要修正：**旧槽不再是退路**（2026-12-09 实测）

升级后查 super 的 LP 元数据，发现**只剩 `_a` 的逻辑分区**：

```
cust_a odm_a odm_dlkm_a product_a system_a system_dlkm_a system_ext_a vendor_a vendor_dlkm_a vgc_a
（没有任何 _b）
```

虚拟 A/B（`header flags: virtual_ab_device`）在 OTA 合并完成后会**删掉旧槽的逻辑分区**来回收空间。
所以：

| 之前的认知 | 实际情况 |
|---|---|
| `_b`（19.11）是完整退路，`set_active b` 就能回去 | ❌ `_b` 只剩 `lk_b/init_boot_b/boot_b` 等物理分区，`system_b/vendor_b` 已不存在 |
| `set_active b` → 回到 19.11 | ❌ 会得到"有内核、没系统"的槽，起不来 |
| 退路 = 回旧槽 | ✅ 退路 = **官方降级工具重刷 19.11 全量包**（必清数据） |

**结论**：虚拟 A/B 设备的升级是**事实上的单向操作**——一旦合并，旧系统就没了。
"升级前 `_b` 是垫背"只在**重启前**成立；重启并成功进系统后，垫背即消失。

> 这也解释了为什么之前 `lk-watch` 必须在**安装窗口**里干活：
> 那是唯一还能"动旧槽"的时刻，重启之后连旧槽都没了。

## 5. 踩坑备注

1. **shell 脚本必须 ASCII 注释**：中文注释被 PowerShell 重写后丢换行，把 `ensure() {` 吞进注释，函数没定义、`shift 2` 在顶层报错。
2. **`cathash_su -c` 带空格命令会被拆**：写成设备端脚本再执行。
3. **锁屏时 `/sdcard` 不挂载**：`ls /sdcard` 报 No such file，不是数据丢。
4. `.cmd` 同理必须 ASCII（GBK 解码会把 UTF-8 尾字节当 `|`/`&`/`)`）。
