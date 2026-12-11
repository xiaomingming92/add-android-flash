#!/system/bin/sh
# vivo DM / telemetry guard (v4)
#
#  1) uninstall SystemHelper (carrier DM) at boot
#  2) block uid of devicereg(10101) / systemhelper(10146) - IPv4 + IPv6
#  3) block host identifier-api.vivo.com.cn
#  4) counting-only probes for moni-*.stsdk / tdc.vivo.com.cn
#  5) self-heal every 60s (netd flushes rules on network change)
#
# All iptables calls use -w (netd often holds the xtables lock).
# Log: /data/adb/vivo-dm-guard/log
#
# NOTE: keep this file ASCII-only; non-ASCII comments got mangled before
#       (lost newlines) by editors that rewrite UTF-8 without BOM.

DIR="/data/adb/vivo-dm-guard"
LOG="$DIR/log"

PKGS="com.vivo.devicereg com.mobiletools.systemhelper"
BLOCK_HOSTS="identifier-api.vivo.com.cn"
PROBE_HOSTS="moni-onrt-stsdk.vivo.com.cn moni-ort-stsdk.vivo.com.cn moni-pnrt-stsdk.vivo.com.cn moni-prt-stsdk.vivo.com.cn tdc.vivo.com.cn"

mkdir -p "$DIR"
log() { echo "$(date '+%m-%d %H:%M:%S') $*" >>"$LOG"; }

ADDED=0
# $1=iptables|ip6tables  $2=I(insert at top)|A(append)  rest=rule
ensure() {
  cmd="$1"
  pos="$2"
  shift 2
  if $cmd -w -C OUTPUT "$@" 2>/dev/null; then
    return 0
  fi
  if [ "$pos" = "I" ]; then
    $cmd -w -I OUTPUT 1 "$@" 2>/dev/null && ADDED=1
  else
    $cmd -w -A OUTPUT "$@" 2>/dev/null && ADDED=1
  fi
}

uid_of() {
  # -u is required: a package uninstalled for user 0 is hidden otherwise
  pm list packages -U -u 2>/dev/null | grep -F "package:$1 " | sed -n 's/.*uid://p' | head -n1
}

ensure_uid_block() {
  u="$1"
  [ -z "$u" ] && return 0
  ensure iptables  I -m owner --uid-owner "$u" -j REJECT
  ensure ip6tables I -m owner --uid-owner "$u" -j REJECT
}

ensure_host_block() {
  h="$1"
  for c in iptables ip6tables; do
    ensure $c I -p tcp --dport 443 -m string --string "$h" --algo bm --to 2000 -j REJECT
    ensure $c I -p udp --dport 443 -m string --string "$h" --algo bm --to 2000 -j REJECT
    ensure $c I -p tcp --dport 80  -m string --string "$h" --algo bm --to 2000 -j REJECT
  done
}

ensure_host_probe() {
  h="$1"
  for c in iptables ip6tables; do
    ensure $c I -p tcp --dport 443 -m string --string "$h" --algo bm --to 2000 -j ACCEPT
    ensure $c I -p udp --dport 443 -m string --string "$h" --algo bm --to 2000 -j ACCEPT
  done
}

apply_all() {
  ADDED=0
  for p in $PKGS; do ensure_uid_block "$(uid_of "$p")"; done
  for h in $BLOCK_HOSTS; do ensure_host_block "$h"; done
  for h in $PROBE_HOSTS; do ensure_host_probe "$h"; done
  [ "$ADDED" = "1" ] && log "rules ensured"
}

uninstall_once() {
  for p in $PKGS; do
    if [ "$(dumpsys package "$p" 2>/dev/null | grep -c 'installed=true')" -gt 0 ]; then
      pm uninstall --user 0 "$p" >/dev/null 2>&1 && log "uninstalled $p"
    fi
  done
}

reset_rules() {
  for c in iptables ip6tables; do
    $c -w -S OUTPUT 2>/dev/null \
      | grep -E 'uid-owner 101(01|46)|--string "(identifier-api|moni-|tdc)' \
      | sed 's/^-A /-D /' > "/data/local/tmp/dm-reset.$$"
    while IFS= read -r r; do
      [ -n "$r" ] && eval "$c -w $r" 2>/dev/null
    done < "/data/local/tmp/dm-reset.$$"
    rm -f "/data/local/tmp/dm-reset.$$"
  done
  log "reset done"
}

# ---- 单实例锁：只对「守护模式」生效；apply/reset 是短命令，不参与 ----
case "$1" in
  apply)
    apply_all
    log "apply done (manual)"
    exit 0
    ;;
  reset)
    reset_rules
    exit 0
    ;;
esac

# ---- 单实例锁（只锁守护模式，避免重复实例）----
PIDF="$DIR/guard.pid"
if [ -f "$PIDF" ]; then
  OLDPID=$(cat "$PIDF" 2>/dev/null)
  if [ -n "$OLDPID" ] && kill -0 "$OLDPID" 2>/dev/null; then
    echo "already running (pid=$OLDPID)"
    exit 0
  fi
fi
echo $$ > "$PIDF"

n=0
while [ "$(getprop sys.boot_completed)" != "1" ] && [ $n -lt 120 ]; do
  sleep 2; n=$((n+1))
done

log "guard start (uid=$(id -u))"
apply_all
uninstall_once

while true; do
  sleep 60
  apply_all
done
