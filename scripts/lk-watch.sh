#!/system/bin/sh
# lk 守护 v2：OTA 期间盯着 lk_a，一旦被改写就立刻 dd 回补丁版。
#
# 与 v1 的区别：先用「首 8 KB 比对」做快速检查（读 8KB，开销极小），
# 只有发现不一致时才做 16 MB 的完整写回 —— 于是可以做到 200 ms 轮询。
#
# 只在本轮升级期间手动运行；重启后自动消失。
#   su -c 'nohup sh /data/adb/lk-watch.sh >/dev/null 2>&1 &'
#
# 日志：/data/adb/lk-watch.log

PATCH=748a4e10b57d8f6e49a0f0d6279d49ba53fd9d82bb3d6e20dfa4a8fd8b3638a1
IMG=/data/local/tmp/lk_patched.img
HEAD=/data/local/tmp/lk_head.bin
LOG=/data/adb/lk-watch.log

[ -f "$IMG" ] || { echo "$(date '+%m-%d %H:%M:%S') [x] 缺少 $IMG" >> "$LOG"; exit 1; }
# 首次运行生成"期望头部"
[ -f "$HEAD" ] || dd if="$IMG" of="$HEAD" bs=8192 count=1 2>/dev/null

echo "$(date '+%m-%d %H:%M:%S') watch start (poll=200ms, expect $PATCH)" >> "$LOG"

while [ "$(getprop sys.boot_completed)" = "1" ]; do
  if ! cmp -s -n 8192 /dev/block/by-name/lk_a "$HEAD" 2>/dev/null; then
    blockdev --setrw /dev/block/by-name/lk_a 2>/dev/null
    dd if="$IMG" of=/dev/block/by-name/lk_a bs=1M conv=fsync 2>/dev/null
    h2=$(sha256sum /dev/block/by-name/lk_a 2>/dev/null | cut -d' ' -f1)
    echo "$(date '+%m-%d %H:%M:%S') restored -> $h2" >> "$LOG"
  fi
  sleep 0.2
done
