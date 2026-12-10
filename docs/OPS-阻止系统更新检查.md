# 运维：阻断系统更新检查

目标：**让"检测更新"的请求不可达**，从而让系统不再弹升级提示。

## 1. 为什么按 UID 封，而不是按域名

- 更新检查由 `com.bbk.updater`（UID `10151`）与 `com.vivo.cota`（UID `10097`）发起；
  具体域名可能随版本变化，**猜域名不可靠**。
- 实测：`iptables -m string` 匹配 SNI/Host（`sysup`）在本机 OUTPUT 上**计数器恒为 0**（不生效），
  所以没有保留这类"看着像拦住了"的假规则。
- 按 UID 封出站，覆盖该应用的全部 IPv4/IPv6 请求，与域名无关。

## 2. 用法

```bash
add-flash ota-ban status     # 看规则条数与计数器
add-flash ota-ban on         # 阻断（并启动 30s 自愈守护）
add-flash ota-ban off        # 解除
add-flash ota-ban install    # 装到 service.d，重启后自动生效
```

设备端等价命令：

```bash
adb push scripts/vivo-ota-ban.sh /data/local/tmp/
adb shell 'su -c sh /data/local/tmp/vivo-ota-ban.sh on|off|status|--install|--reset'
```

## 3. 机制

| 项 | 实现 |
|---|---|
| 拦截 | `iptables/ip6tables -I OUTPUT 1 -m owner --uid-owner 10151/10097 -j REJECT` |
| 幂等 | 每轮**先删干净再插入**（本机 `-C` 判定不可靠，规则已删仍返回 0） |
| 并发 | `mkdir /data/adb/vivo-ota-ban.lock` 互斥（keeper 与手动 `on` 会互相删插） |
| 自愈 | keeper 每 30s 重放；系统网络栈清理规则后最多 30s 恢复 |
| 持久 | `--install` 写 `service.d/99-vivo-ota-ban.sh` + `98-vivo-ota-ban-boot.sh`（开机执行 on） |
| 解除 | `off` 落 `/data/adb/vivo-ota-ban.off` 标记、杀 keeper、删规则 |

## 4. 验证

```bash
add-flash ota-ban status
# 期望：规则数=4（v4/v6 × 2 个 UID），并列出两条 uid-owner 规则
```

**端到端验证（2026-12-10 已实测通过）**：

1. 重开 `设置`：**不再提示"有新版本"**；
2. 「系统管理与升级」入口：**红点消失**；
3. 结论：更新检查的出站请求确实被 REJECT（不是"界面没刷新"）。

**强化证据（2026-12-10 重启后实测）**：

```
规则数=4
  -A OUTPUT -m owner --uid-owner 10097 -c 31 1860 -j REJECT
  -A OUTPUT -m owner --uid-owner 10151 -c  7  420 -j REJECT
```

`-c 31 1860` / `-c 7 420` 是**系统更新检查真的发出去、又被 REJECT 掉的包数与字节数**。
这比"界面不提示"更硬：说明拦截发生在网络栈，而不是界面没刷新。

**重启后自动生效**也已验证：`ota-ban install` → 重启 → `status` 仍是 4 条，
`process_passive_update_available=0`、`bbk_update_notice=0` 都被开机脚本重放。

## 5. 已知限制

- **重启后失效**，除非执行过 `add-flash ota-ban install`；
- 如果 vivo 把更新检查迁到别的包，UID 列表要跟着改（`scripts/vivo-ota-ban.sh` 顶部的 `UIDS`）；
- 拦的是 updater **整个出站通道**：本地升级也走同一个 updater，要做本地升级请先 `ota-ban off`；
- 属于"网络层阻断"，不是系统级禁用：重装/恢复出厂会失效。

## 6. 顺带清掉"系统管理与升级"入口的红点

红点不是通知，而是 Settings 里的几个标记位（实测于 2026-12-10）：

| 键 | 命名空间 | 原值 | 清掉后 |
|---|---|---|---|
| `bbk_update_notice` | system | 1 | 0 |
| `process_passive_update_available` | global | 1 | 0 |
| `process_active_update_available` | global | 0 | 0 |
| `delayed_boot_passive_update_available` | global | 1 | 0 |
| `delayed_boot_active_update_available` | global | 0 | 0 |
| `com.bbk.updater.silent` | global | 0 | 1 |

`ota-ban on` 会顺带执行这些写入，并 `am force-stop com.bbk.updater`；
keeper 每 30s 重放一次（防止被重新写回）。

手动等价：

```bash
settings put system bbk_update_notice 0
settings put global process_passive_update_available 0
settings put global delayed_boot_passive_update_available 0
settings put global com.bbk.updater.silent 1
am force-stop com.bbk.updater
```

> 若红点仍不消失：说明它来自 `com.vivo.tipssdk`（updater 里的 TipsProvider）。
> 下一步可选 `pm disable-user --user 0 com.bbk.updater`（更彻底，但"系统升级"入口可能报错）。

