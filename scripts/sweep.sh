#!/system/bin/sh
# 扫频实验：固定若干档上限，各压到热平衡，记录平衡温度与实际频率。
#
#   su -c "nohup sh /data/local/tmp/sweep.sh >/dev/null 2>&1 &"
#
# 目的：得到"上限 -> 热平衡外壳温度"的能力曲线，用来反推适配函数 f(skin) -> cap
#
# 输出：
#   /data/local/tmp/sweep.csv      每 1s: level,t,cur0,cur4,cur7,cap0,cap4,cap7,skin,batt,th
#   /data/adb/sweep.log            每个 level 的平衡点摘要

F=/proc/powerhal_cpu_ctrl/perfserv_freq
OUT=/data/local/tmp/sweep.csv
LOG=/data/adb/sweep.log
LEVELS="3800000 3200000 2600000"   # 大核上限：90% / 76% / 62%
LOAD_SEC=240                        # 每档压 4 分钟（前 2 分钟用来升温）
SAMPLE_SEC=240

log() { echo "$(date '+%m-%d %H:%M:%S') $*" >> "$LOG"; }

# 停掉 keeper，避免它和本实验打架
pkill -f power-unlock.sh 2>/dev/null
sleep 1

echo "level,t,cur0,cur4,cur7,cap0,cap4,cap7,skin,batt,th" > "$OUT"
log "sweep start levels=[$LEVELS]"

for big in $LEVELS; do
  med=$((big * 3500000 / 4210000))
  lit=2700000
  [ "$big" -lt 3000000 ] && lit=2200000

  # 固定上限，并持续压回去（HAL 会抢）
  (
    while :; do
      echo "0 1500000 $lit" > "$F"
      echo "4 2000000 $med" > "$F"
      echo "7 300000 $big" > "$F"
      sleep 2
    done
  ) &
  HOLDER=$!

  # 负载
  for i in $(seq 1 8); do (sha256sum /dev/zero >/dev/null 2>&1 &) ; done

  start=$(date +%s)
  while :; do
    now=$(date +%s); el=$((now - start))
    [ "$el" -ge "$SAMPLE_SEC" ] && break
    c0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq 2>/dev/null)
    c4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_cur_freq 2>/dev/null)
    c7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_cur_freq 2>/dev/null)
    m0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)
    m4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_max_freq 2>/dev/null)
    m7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_max_freq 2>/dev/null)
    sk=$(for z in /sys/class/thermal/thermal_zone*; do
           case "$(cat $z/type 2>/dev/null)" in tz_shell) cat $z/temp 2>/dev/null;; esac
         done | head -1)
    bt=$(for z in /sys/class/thermal/thermal_zone*; do
           case "$(cat $z/type 2>/dev/null)" in battery) cat $z/temp 2>/dev/null;; esac
         done | head -1)
    th=$(dumpsys thermalservice 2>/dev/null | grep -m1 'Thermal Status' | awk '{print $3}')
    echo "$big,$el,$c0,$c4,$c7,$m0,$m4,$m7,$sk,$bt,$th" >> "$OUT"
    sleep 1
  done

  # 收尾：停负载、停 holder
  pkill -f "sha256sum /dev/zero"
  kill $HOLDER 2>/dev/null

  # 平衡点：最后 30 个样本的 skin 均值
  eq=$(awk -F, -v lvl="$big" 'NR>1 && $1==lvl {s[NR]=$9} END {n=0; t=0; for (i=NR-29; i<=NR; i++) if (s[i]!="") {t+=s[i]; n++} if (n) printf "%d", t/n}' "$OUT")
  log "level=$big eq_skin=${eq}mC"

  # 冷却 90 秒，避免上一档余温污染下一档
  sleep 90
done

log "sweep done"
# 恢复 keeper
nohup sh /data/adb/service.d/99-power-unlock.sh >/dev/null 2>&1 &
