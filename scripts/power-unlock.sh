#!/system/bin/sh
# vivo PD2509 性能上限恢复 + 温控适配 v3
#
# 模型：
#   上限 = 能力，常态给到硬件满频（B0 带 4.21G）
#   温度上来后按"连续带"退，退的幅度有实测依据（见 docs/PERF-温控实测-v2.md）
#   电池温度是硬约束：>= 45C 至少降到 B2
#
# 写入格式（/proc/powerhal_cpu_ctrl/perfserv_freq）： <cpu> <min> <max>，必须逐条写
# 配置：/data/adb/power-policy.conf
# 关闭：touch /data/adb/power-unlock.off
# 日志：/data/adb/power-unlock.log

F=/proc/powerhal_cpu_ctrl/perfserv_freq
CONF=/data/adb/power-policy.conf
OFF=/data/adb/power-unlock.off
LOG=/data/adb/power-unlock.log

# 默认阈值/档位（配置缺失时）
TH0=43000; TH1=46000; TH2=48000
HYST=1500
BATT_LIMIT=45000
B0="4210000 3500000 2700000"
B1="3200000 3000000 2200000"
B2="2600000 2600000 1900000"
B3="2000000 2200000 1800000"

log() { echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }

tmp_by_type() {
  for z in /sys/class/thermal/thermal_zone*; do
    case "$(cat "$z/type" 2>/dev/null)" in
      "$1") cat "$z/temp" 2>/dev/null; return 0 ;;
    esac
  done
  echo 0
}

load_conf() {
  [ -f "$CONF" ] || return 0
  while read -r key a b c d; do
    case "$key" in
      TH)   TH0="$a"; TH1="$b"; TH2="$c" ;;
      HYST) HYST="$a" ;;
      BATT) BATT_LIMIT="$a" ;;
      B0)   B0="$a $b $c" ;;
      B1)   B1="$a $b $c" ;;
      B2)   B2="$a $b $c" ;;
      B3)   B3="$a $b $c" ;;
    esac
  done < "$CONF"
}

band_val() {
  case "$1" in
    0) echo "$B0" ;;
    1) echo "$B1" ;;
    2) echo "$B2" ;;
    *) echo "$B3" ;;
  esac
}

apply_band() {
  set -- $(band_val "$1")
  big="$1"; med="$2"; lit="$3"
  echo "0 1500000 $lit" > "$F"
  echo "4 2000000 $med" > "$F"
  echo "7 300000 $big" > "$F"
}

while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 2; done
[ -w "$F" ] || { log "node 不可写，退出"; exit 1; }
[ -e "$OFF" ] && { log "已关闭（flag 存在）"; exit 0; }

load_conf
log "keeper v3 start th=$TH0/$TH1/$TH2 hyst=$HYST batt=$BATT_LIMIT"

band=0
apply_band 0
log "band=B0 -> $B0"

while :; do
  if [ -e "$OFF" ]; then
    log "flag 出现，退出（上限交还系统）"
    exit 0
  fi

  skin=$(tmp_by_type tz_shell)
  batt=$(tmp_by_type battery)
  old=$band

  # 升温：跨过阈值就降一档
  if [ "$band" -eq 0 ] && [ "$skin" -ge "$TH0" ] 2>/dev/null; then band=1
  elif [ "$band" -eq 1 ] && [ "$skin" -ge "$TH1" ] 2>/dev/null; then band=2
  elif [ "$band" -eq 2 ] && [ "$skin" -ge "$TH2" ] 2>/dev/null; then band=3
  fi

  # 降温：低于阈值 - 迟滞才升一档
  if [ "$band" -eq 1 ] && [ "$skin" -lt $((TH0 - HYST)) ] 2>/dev/null; then band=0
  elif [ "$band" -eq 2 ] && [ "$skin" -lt $((TH1 - HYST)) ] 2>/dev/null; then band=1
  elif [ "$band" -eq 3 ] && [ "$skin" -lt $((TH2 - HYST)) ] 2>/dev/null; then band=2
  fi

  # 电池一票否决：至少 B2
  if [ "$batt" -ge "$BATT_LIMIT" ] 2>/dev/null && [ "$band" -lt 2 ]; then
    band=2
  fi

  if [ "$band" -ne "$old" ]; then
    apply_band "$band"
    log "band=B${band} (skin=$((skin / 1000))C batt=$((batt / 1000))C) -> $(band_val "$band")"
  else
    apply_band "$band"   # 持续压回去，防 HAL 覆盖
  fi

  sleep 2
done
