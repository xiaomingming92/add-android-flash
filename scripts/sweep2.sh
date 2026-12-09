#!/system/bin/sh
# 扫频实验 v2：冷基线门控 + 长时压载 + 平衡判据
#
#   su -c "nohup sh /data/local/tmp/sweep2.sh >/dev/null 2>&1 &"
#
# 修正 v1 的三个问题：
#   1) 每档开始前必须等外壳降到 BASE_T 以下并稳定（冷基线一致）
#   2) 每档压 LOAD_SEC 秒，直到热平衡
#   3) 只用 OPP 合法频率（否则会被内核就近对齐）
#
# 输出：
#   /data/local/tmp/sweep2.csv   每 1s: level,cur0,cur4,cur7,cap0,cap4,cap7,skin,batt,th
#   /data/adb/sweep2.log         每档摘要（冷基线/平衡点/斜率）

F=/proc/powerhal_cpu_ctrl/perfserv_freq
OUT=/data/local/tmp/sweep2.csv
LOG=/data/adb/sweep2.log
BASE_T=38000        # 冷基线：外壳 38.0C
COOL_TIMEOUT=1200   # 最多等 20 分钟降温
LOAD_SEC=600        # 每档压 10 分钟

# level 定义： 大核 中核 小核   （全部 OPP 合法值）
LEVELS="4210000:3500000:2700000 3800000:3400000:2500000 3200000:3000000:2200000 2600000:2600000:1900000"

log() { echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }

skin() {
  for z in /sys/class/thermal/thermal_zone*; do
    case "$(cat "$z/type" 2>/dev/null)" in
      tz_shell) cat "$z/temp" 2>/dev/null; return 0 ;;
    esac
  done
  echo 0
}
batt() {
  for z in /sys/class/thermal/thermal_zone*; do
    case "$(cat "$z/type" 2>/dev/null)" in
      battery) cat "$z/temp" 2>/dev/null; return 0 ;;
    esac
  done
  echo 0
}

pkill -f power-unlock.sh 2>/dev/null
pkill -f "sha256sum /dev/zero" 2>/dev/null
sleep 2

echo "level,cur0,cur4,cur7,cap0,cap4,cap7,skin,batt,th" > "$OUT"
log "sweep2 start base=${BASE_T}mC load=${LOAD_SEC}s"

for spec in $LEVELS; do
  big=$(echo "$spec" | cut -d: -f1)
  med=$(echo "$spec" | cut -d: -f2)
  lit=$(echo "$spec" | cut -d: -f3)

  # ---- 冷基线门控 ----
  t0=$(date +%s)
  while :; do
    sk=$(skin)
    [ "$sk" -le "$BASE_T" ] 2>/dev/null && break
    now=$(date +%s)
    [ $((now - t0)) -ge "$COOL_TIMEOUT" ] && { log "level=$big 冷却超时(skin=$sk)，跳过"; sk=""; break; }
    sleep 5
  done
  [ -z "$sk" ] && continue
  log "level=$big baseline_skin=${sk}mC ( cooled $($( : ) ; echo $(( $(date +%s) - t0 )) )s )"

  # ---- 固定上限并持续压回去 ----
  (
    while :; do
      echo "0 1500000 $lit" > "$F"
      echo "4 2000000 $med" > "$F"
      echo "7 300000 $big" > "$F"
      sleep 2
    done
  ) &
  HOLDER=$!

  # ---- 负载 ----
  for i in 1 2 3 4 5 6 7 8; do (sha256sum /dev/zero >/dev/null 2>&1 &) ; done

  start=$(date +%s)
  while :; do
    now=$(date +%s); el=$((now - start))
    [ "$el" -ge "$LOAD_SEC" ] && break
    c0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq 2>/dev/null)
    c4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_cur_freq 2>/dev/null)
    c7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_cur_freq 2>/dev/null)
    m0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)
    m4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_max_freq 2>/dev/null)
    m7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_max_freq 2>/dev/null)
    sk=$(skin); bt=$(batt)
    th=$(dumpsys thermalservice 2>/dev/null | grep -m1 'Thermal Status' | awk '{print $3}')
    echo "$big,$c0,$c4,$c7,$m0,$m4,$m7,$sk,$bt,$th" >> "$OUT"
    sleep 1
  done

  pkill -f "sha256sum /dev/zero"
  kill $HOLDER 2>/dev/null
  sleep 3

  # ---- 平衡判据：最后 60 个样本的斜率 ----
  sum=$(awk -F, -v lvl="$big" '
    NR>1 && $1==lvl { n++; if (n>60) { s1+=$8; c1++ } else { s2+=$8; c2++ } }
    END {
      if (c1>0 && c2>0) { a=s1/c1; b=s2/c2; printf "%d %d %d", a, b, a-b }
      else printf "0 0 0"
    }' "$OUT")
  eq=$(echo "$sum" | cut -d' ' -f1)
  first=$(echo "$sum" | cut -d' ' -f2)
  delta=$(echo "$sum" | cut -d' ' -f3)
  log "level=$big equil_skin=${eq}mC early=${first}mC delta_10min=${delta}mC"
done

log "sweep2 done"
nohup sh /data/adb/service.d/99-power-unlock.sh >/dev/null 2>&1 &
