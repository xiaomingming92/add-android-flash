#!/system/bin/sh
# 卸载：停止循环并删除开机启动器
p=/data/local/tmp/vivo-notice-suppress.pid
[ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null
rm -f /data/adb/vivo-notice-suppress.sh
rm -f /data/adb/service.d/90-vivo-notice-suppress.sh
rm -f /data/local/tmp/vivo-notice-suppress.pid
echo "uninstalled"