# 09 · 运营商 DM / 遥测守护（v3）

`91-vivo-dm-guard.sh` —— 丢进 `/data/adb/service.d/`，由 KSU 开机执行，常驻自愈。

> 内置单实例锁（`/data/adb/vivo-dm-guard/guard.pid`）：重复执行会打印 `already running (pid=N)` 并退出，
> 避免手动重启/`doctor --fix` 叠加出多个守护实例。

## 1. 解决什么问题

`com.vivo.devicereg`（移动+电信 DM）与 `com.mobiletools.systemhelper`（联通 DM）在 vivo 上：

- `pm disable-user` 重启后被改回来（用户态标记被重置）；
- `pm uninstall --user 0` **重启后也会被恢复**（实测 `firstInstallTime` 不变 ⇒ vivo 没重装 APK，只是把"已卸载"标记重置了）。

所以只靠 PackageManager 管不住，必须在内核防火墙层按 **uid** 拦。

## 2. 它做什么

```
开机（等 sys.boot_completed=1）:
  1) 解析 uid（pm list packages -U -u）→ v4/v6 REJECT
  2) 按域名阻断 identifier-api.vivo.com.cn（实测不影响云账户登录）
  3) 对两个包各做一次 pm uninstall --user 0
常驻:
  4) 每 60 秒 ensure 一遍：缺规则就补，日志只在真的补了才写一行
```

所有 `iptables` 调用都带 `-w`（netd 常持 xtables 锁，不加会偶发失败）。

## 3. 规则布局（顺序很重要）

```
OUTPUT
 ├─ uid 10146 REJECT          ← 这两条必须最先：否则任何一个 "… -j ACCEPT" 都会先放行
 ├─ uid 10101 REJECT
 ├─ identifier-api  tcp/80 udp/443 tcp/443  REJECT   ← QUIC 走 udp/443，不拦等于没拦
 ├─ moni-*.stsdk / tdc  tcp/443 udp/443  ACCEPT（只计数，不改行为）
 └─ NFQUEUE ×3 / oem_out / fw_OUTPUT / wifi / mobile / …  ← vivo、netd 自己的链
```

**为什么全插在最前**：vivo 自己有一堆链（`oem_out`、`fw_OUTPUT`、`mobile`…），里面可能直接 ACCEPT；
排在它们后面的规则不但拦不住，连计数都是 0（假阴性）。我们踩过这个坑。

**为什么探针用 ACCEPT 而不是 LOG**：`-j LOG` 会刷 dmesg；ACCEPT 只让包继续走，`-v` 里就有计数。

## 4. 看"账单"

```sh
su -c 'iptables -L OUTPUT -n -v' | grep -E 'stsdk|tdc|identifier|uid match 101'
su -c 'iptables -Z OUTPUT'        # 清零，重新开始计时
```

第一列是包数、第二列是字节数。探针那几条**涨了**就说明这些域名真有流量。

## 5. 回滚

```sh
su -c 'sh /data/adb/service.d/91-vivo-dm-guard.sh reset'   # 只删本脚本的规则
su -c 'rm /data/adb/service.d/91-vivo-dm-guard.sh'         # 连守护一起停
su -c 'pkill -f vivo-dm-guard'
su -c 'pm install-existing com.vivo.devicereg'             # 想恢复包的话
```

## 6. 为什么只按 uid 拦这两个包

| 包 | uid | 能按 uid 拦吗 |
|---|---|---|
| `com.vivo.devicereg` | 10101 | ✅ 独立 uid |
| `com.mobiletools.systemhelper` | 10146 | ✅ 独立 uid |
| `com.vivo.vms` | **1000** | ❌ 与 `system_server` 共用 uid，拦了整个系统断网 |
| `com.mobile.cos.iroaming` | **1000** | ❌ 同上 |

后两个只能域名级（hosts / SNI 匹配），本脚本不碰。

## 7. 踩过的坑

1. **`pm list packages` 不带 `-u`**：已为用户卸载的包不出现 → uid 取空 → 规则静默不加。
   表现：日志只有 `guard start`，没有 `rules ensured`。
2. **`-w` 不能省**：netd 持锁时 `iptables` 直接失败，而被 `2>/dev/null` 吞掉。
3. **顺序**：规则必须插在 netd/vivo 链之前（见 §3）。
4. **探针位置**：放在 vivo 链之后会永远为 0，误判成"没流量"。
