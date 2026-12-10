#!/system/bin/sh
# lk 守护 v2.1：OTA 期间盯着 lk_<slot>，一旦被改写成非源版本就立刻 dd 回源 LK。
#
# 用法：lk-watch.sh [slot] [img]
#   slot 缺省 a（兼容旧调用）；img 缺省 /data/local/tmp/lk_source.img
#
# 只守对槽：slot == 当前活动槽时拒绝启动（守护绝不写正在跑的槽）。
# 只在本轮升级期间手动运行；重启后自动消失。
#
#   su -c 'nohup sh /data/adb/lk-watch.sh b >/dev/null 2>&1 &'
#
# 日志：/data/adb/lk-watch_<slot>.log

T="${1:-a}"
IMG="${2:-/data/local/tmp/lk_source.img}"
HEAD="/data/local/tmp/lk_head_${T}.bin"
LOG="/data/adb/lk-watch_${T}.log"
PID="/data/adb/lk-watch_${T}.pid"

case "$T" in
  a|b) ;;
  *) echo "[x] slot 必须是 a 或 b: $T" >>"$LOG"; exit 2 ;;
esac

ACTIVE=$(getprop ro.boot.slot_suffix | tr -d '_')
if [ "$T" = "$ACTIVE" ]; then
  echo "[x] slot $T 是活动槽，守护只写对槽" >>"$LOG"
  exit 2
fi

if [ -f "$PID" ] && kill -0 "$(cat "$PID")" 2>/dev/null; then
  echo "already running ($(cat "$PID"))" >>"$LOG"
  exit 0
fi
echo $$ >"$PID"

if [ ! -f "$IMG" ]; then
  echo "[x] 缺少 $IMG" >>"$LOG"
  rm -f "$PID"
  exit 1
fi

EXPECT=$(sha256sum "$IMG" 2>/dev/null | cut -d' ' -f1)
if [ -z "$EXPECT" ]; then
  echo "[x] 无法计算 $IMG 摘要" >>"$LOG"
  rm -f "$PID"
  exit 1
fi

# 每次启动都重算期望头部，避免上一轮的 HEAD 残留
dd if="$IMG" of="$HEAD" bs=8192 count=1 2>/dev/null

echo "$(date '+%m-%d %H:%M:%S') watch start slot=$T (poll=200ms, expect $EXPECT)" >>"$LOG"

while [ "$(getprop sys.boot_completed)" = "1" ]; do
  if ! cmp -s -n 8192 "/dev/block/by-name/lk_${T}" "$HEAD" 2>/dev/null; then
    blockdev --setrw "/dev/block/by-name/lk_${T}" 2>/dev/null
    dd if="$IMG" of="/dev/block/by-name/lk_${T}" bs=1M conv=fsync 2>/dev/null
    h2=$(sha256sum "/dev/block/by-name/lk_${T}" 2>/dev/null | cut -d' ' -f1)
    echo "$(date '+%m-%d %H:%M:%S') restored -> $h2" >>"$LOG"
  fi
  sleep 0.2
done

rm -f "$PID"
