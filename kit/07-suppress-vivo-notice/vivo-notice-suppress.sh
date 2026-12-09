#!/system/bin/sh
# vivo "系统空间数据被损坏" 通知压制（只针对 com.vivo.daemonService 的 10011/10012）
# 出现即 snooze 100 年（≈永久）；后台每 20 秒检查一次
LOG=/data/local/tmp/vivo-notice-suppress.log
DUR=3153600000000          # 100 年
IDS='10011|10012'
INTERVAL=20

log(){ echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }

# 日志超过 200KB 时截断，避免无限增长
trim_log(){
  [ -f "$LOG" ] || return 0
  sz=$(wc -c < "$LOG" 2>/dev/null || echo 0)
  [ "$sz" -gt 204800 ] && tail -200 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
}

snooze_once(){
  cmd notification list 2>/dev/null \
    | grep -E "\|com\.vivo\.daemonService\|($IDS)\|" \
    | while read -r k; do
        [ -z "$k" ] && continue
        if cmd notification snooze --for "$DUR" "$k" >/dev/null 2>&1; then
          log "snoozed: $k"
        fi
      done
}

PIDF=/data/local/tmp/vivo-notice-suppress.pid
if [ -f "$PIDF" ] && kill -0 "$(cat "$PIDF")" 2>/dev/null; then
  exit 0
fi
echo $$ > "$PIDF"
log "started pid=$$ ids=$IDS dur=$DUR interval=$INTERVAL"
while true; do
  snooze_once
  trim_log
  sleep "$INTERVAL"
done
