#!/system/bin/sh
# 阻断 vivo 系统更新检查（"请求不可达"）
#
#   adb push scripts/vivo-ota-ban.sh /data/local/tmp/
#   adb shell chmod 755 /data/local/tmp/vivo-ota-ban.sh
#   adb shell 'su -c sh /data/local/tmp/vivo-ota-ban.sh on|off|status|--install'
#
# 判据：只按 UID 封出站（不猜域名）
#   com.bbk.updater = 10151   com.vivo.cota = 10097
#
# 实测（2026-12-10）：
#   `su 10151 -c "ping ..."` → 0 received +1 errors，规则计数 +1 → 拦截有效
#   曾试过 `-m string` 匹配 SNI/Host（sysup），计数器恒为 0（本机 OUTPUT 上不生效），
#   已移除——不留"以为拦了"的假规则。
#
# 重启会丢（netd 清规则）：`--install` 会装一个开机重放脚本。

set -u
UIDS="10151 10097"
LOG=/data/adb/vivo-ota-ban.log
SVC=/data/adb/service.d/99-vivo-ota-ban.sh
BOOT=/data/adb/service.d/98-vivo-ota-ban-boot.sh
OFFFLAG=/data/adb/vivo-ota-ban.off
KEEP_PID=/data/adb/vivo-ota-ban.pid
LOCK=/data/adb/vivo-ota-ban.lock

log() { echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }

# 本机 `-C` 判定不可靠（规则已删仍返回 0），所以用「先删干净再插入」保证幂等：
# 每轮恰好一条规则，重复执行不会叠加。
apply() {
  # 防并发：keeper 与手动 on 同时跑会互相删插，导致规则数抖动
  if ! mkdir "$LOCK" 2>/dev/null; then return 0; fi
  trap 'rmdir "$LOCK" 2>/dev/null' EXIT
  for u in $UIDS; do
    for c in iptables ip6tables; do
      while $c -w -D OUTPUT -m owner --uid-owner "$u" -j REJECT 2>/dev/null; do :; done
      $c -w -I OUTPUT 1 -m owner --uid-owner "$u" -j REJECT 2>/dev/null
    done
  done
  rmdir "$LOCK" 2>/dev/null
  trap - EXIT
}

remove() {
  for u in $UIDS; do
    while iptables -w -C OUTPUT -m owner --uid-owner "$u" -j REJECT 2>/dev/null; do
      iptables -w -D OUTPUT -m owner --uid-owner "$u" -j REJECT
    done
    while ip6tables -w -C OUTPUT -m owner --uid-owner "$u" -j REJECT 2>/dev/null; do
      ip6tables -w -D OUTPUT -m owner --uid-owner "$u" -j REJECT
    done
  done
}

# 红点（"系统管理与升级"入口上的数字标记）来自这几个 Settings 键：
#   system: bbk_update_notice
#   global: process_active_update_available / process_passive_update_available
#           delayed_boot_active_update_available / delayed_boot_passive_update_available
#           com.bbk.updater.silent
clear_badge() {
  settings put system bbk_update_notice 0 2>/dev/null
  for k in process_active_update_available process_passive_update_available \
           delayed_boot_active_update_available delayed_boot_passive_update_available; do
    settings put global "$k" 0 2>/dev/null
  done
  settings put global com.bbk.updater.silent 1 2>/dev/null
  am force-stop com.bbk.updater 2>/dev/null
}

count() {
  a=$(iptables  -w -S OUTPUT 2>/dev/null | grep -cE "uid-owner (10151|10097)" || true)
  b=$(ip6tables -w -S OUTPUT 2>/dev/null | grep -cE "uid-owner (10151|10097)" || true)
  echo "$(( ${a:-0} + ${b:-0} ))"
}

case "${1:-status}" in
  on)
    rm -f "$OFFFLAG"
    clear_badge
    if [ -f "$KEEP_PID" ]; then kill "$(cat "$KEEP_PID")" 2>/dev/null; rm -f "$KEEP_PID"; fi
    apply
    log "on rules=$(count)"
    echo "OTA BAN ON  规则数=$(count)"
    echo "  已封 UID: $UIDS（com.bbk.updater / com.vivo.cota，IPv4+IPv6）"
    echo "  已清红点标记（bbk_update_notice / *_update_available）"
    if [ -f "$KEEP_PID" ] && kill -0 "$(cat "$KEEP_PID")" 2>/dev/null; then
      echo "  自愈守护: 已在运行 (pid=$(cat "$KEEP_PID"))"
    else
      nohup sh "$0" --keep >/dev/null 2>&1 &
      echo $! > "$KEEP_PID"
      echo "  自愈守护: 已启动，每 30s 重放规则"
    fi
    ;;
  off)
    touch "$OFFFLAG"
    if [ -f "$KEEP_PID" ]; then kill "$(cat "$KEEP_PID")" 2>/dev/null; rm -f "$KEEP_PID"; fi
    remove
    log "off"
    echo "OTA BAN OFF 规则数=$(count)"
    ;;
  status)
    echo "规则数=$(count)"
    iptables -w -v -S OUTPUT 2>/dev/null | grep -E "uid-owner (10151|10097)" | sed 's/--reject-with.*//' | sed 's/^/  /'
    echo "  日志: $LOG"
    ;;
  --keep)
    while :; do
      [ -f "$OFFFLAG" ] && exit 0
      apply
      clear_badge
      sleep 30
    done
    ;;
  --reset)
    remove
    log "reset rules=$(count)"
    echo "已清理 OTA ban 规则  剩余=$(count)"
    ;;
  --install)
    cp "$0" "$SVC"
    chmod 755 "$SVC"
    printf '#!/system/bin/sh\nsh %s on\n' "$SVC" > "$BOOT"
    chmod 755 "$BOOT"
    echo "已安装:"
    echo "  $SVC   （手动用）"
    echo "  $BOOT  （开机执行 on）"
    ;;
  *)
    echo "用法: $0 on|off|status|--install"
    exit 2
    ;;
esac
