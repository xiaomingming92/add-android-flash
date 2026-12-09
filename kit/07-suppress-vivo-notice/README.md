# 压制 vivo "系统空间数据被损坏" 通知（只针对该检测）

作用：**只**让 `/data/adb/` 下的脚本在开机后循环检查，一旦 `com.vivo.daemonService` 的
`10011 / 10012` 号通知出现，就立即 `snooze` **100 年（≈永久）**（即不展示）。

- 不影响该 App 的其它通知（例如 `10100`）
- 不改系统分区、不改 APK、不需要每次手动操作；每 20 秒检查一次，日志超 200KB 自动截断
- 只压"通知栏"这一个分发渠道；更新页、开机引导页等其它渠道不在此列

## 安装

脚本已装到设备：

```
/data/adb/vivo-notice-suppress.sh                     循环脚本（60s 检查一次）
/data/adb/service.d/90-vivo-notice-suppress.sh        KSU 开机启动器
/data/local/tmp/vivo-notice-suppress.log              运行日志
/data/local/tmp/vivo-notice-suppress.pid              单实例锁
```

重装/新机安装（设备需 root）：

```sh
adb push vivo-notice-suppress.sh      /data/local/tmp/
adb push 90-vivo-notice-suppress.sh   /data/local/tmp/
adb shell su -c 'mkdir -p /data/adb/service.d'
adb shell su -c 'cp /data/local/tmp/vivo-notice-suppress.sh /data/adb/ && chmod 755 /data/adb/vivo-notice-suppress.sh'
adb shell su -c 'cp /data/local/tmp/90-vivo-notice-suppress.sh /data/adb/service.d/ && chmod 755 /data/adb/service.d/90-vivo-notice-suppress.sh'
adb shell su -c 'nohup sh /data/adb/vivo-notice-suppress.sh >/dev/null 2>&1 &'
```

## 验证

```sh
adb shell su -c 'cat /data/local/tmp/vivo-notice-suppress.log'      # 应有 started / snoozed
adb shell su -c 'kill -0 $(cat /data/local/tmp/vivo-notice-suppress.pid) && echo alive'
adb shell su -c 'cmd notification list | grep daemonService'         # 期望看不到 10011/10012
```

## 卸载

```sh
adb shell su -c 'sh /data/local/tmp/uninstall-suppress.sh'   # 或按下面手动
adb shell su -c 'kill $(cat /data/local/tmp/vivo-notice-suppress.pid) 2>/dev/null'
adb shell su -c 'rm -f /data/adb/vivo-notice-suppress.sh /data/adb/service.d/90-vivo-notice-suppress.sh /data/local/tmp/vivo-notice-suppress.pid'
```

## 已知边界

| 边界 | 说明 |
|---|---|
| 有效期 | snooze 设 100 年（≈永久）；每次开机脚本重跑，等于永不过期 |
| 通知 id 变化 | 若 vivo 换 id（不只是 10011/10012），需改脚本里的 `IDS` |
| 只能压通知栏 | 更新页提示、开机"修复系统"页属于其它机制，管不了 |
| 不是修复 | 校验结论本身仍是"系统文件被修改"，只是不打扰你 |

## 为什么不做"可划走"

该通知由 App 自己设置 `flags = ONGOING_EVENT | CAN_COLORIZE | NO_DISMISS`，
改这个标志需要修改 `VivoDaemonService.apk`（系统应用）并做 systemless 替换，成本远大于收益。
所以按"能滑走就滑走，不能就算了"的策略，选择了**不展示**。

## 曾试过但不可行的路径

| 方法 | 结果 |
|---|---|
| `appops set --uid com.vivo.daemonService POST_NOTIFICATION ignore` | 范围覆盖整个 uid 1000（全系统），且实测未生效 → 已还原为 `allow` |
| `pm revoke ... POST_NOTIFICATIONS` | 权限标记带 `SYSTEM_FIXED`，revoke 无效 |
| 改 `/data/system/notification_policy.xml` | 该文件是 vivo 私有 **ABX 二进制**格式（`ABX\0` 头），非标准 XML，不能直接编辑 |
| `pm disable-user com.vivo.daemonService` | 会杀掉整个守护进程，风险大，未采用 |
