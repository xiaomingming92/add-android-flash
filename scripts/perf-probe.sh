#!/system/bin/sh
# 性能/温度 1Hz 采样器（用于拟合温控适配函数）
#
#   adb shell 'su -c "nohup sh /data/local/tmp/perf-probe.sh 900 >/dev/null 2>&1 &"'
#
# 输出：/data/local/tmp/perf-probe.csv
# 列：t, cur0, cur4, cur7, max0, max4, max7, th, skin, batt, cpumax, load1, tier
#   t       = 相对秒
#   cur*    = 当前频率（实时负载的真实表现）
#   max*    = 上限（我们的 keeper 与 HAL 抢的结果）
#   th      = Android Thermal Status（每 5s 取一次）
#   skin    = tz_shell 外壳温度（毫摄氏度）
#   batt    = 电池温度（毫摄氏度）
#   cpumax  = 所有 thermal zone 的最高温度（排除异常值）
#   load1   = /proc/loadavg 的 1 分钟值 ×100
#   tier    = 我们 keeper 最后写入的档位（从日志尾巴取）

DUR="${1:-900}"
OUT=/data/local/tmp/perf-probe.csv
F=/proc/powerhal_cpu_ctrl/perfserv_freq

zone_by_type() {
  for z in /sys/class/thermal/thermal_zone*; do
    case "$(cat "$z/type" 2>/dev/null)" in
      "$1") cat "$z/temp" 2>/dev/null; return 0 ;;
    esac
  done
  echo 0
}

cpumax() {
  cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null \
    | awk '$1 ~ /^[0-9]+$/ && $1 < 110000 { if ($1 > m) m = $1 } END { print (m ? m : 0) }'
}

tier_of() {
  tail -n 20 /data/adb/power-unlock.log 2>/dev/null | grep 'tier=' | tail -n1 | sed -n 's/.*tier=\(T[0-6]\).*/\1/p'
}

echo "t,cur0,cur4,cur7,max0,max4,max7,th,skin,batt,cpumax,load1,tier" > "$OUT"

start=$(date +%s)
n=0
th=0
while :; do
  now=$(date +%s)
  el=$((now - start))
  [ "$el" -ge "$DUR" ] && break

  # thermal status 每 5 次采样取一次（dumpsys 较重）
  if [ $((n % 5)) -eq 0 ]; then
    s=$(dumpsys thermalservice 2>/dev/null | grep -m1 'Thermal Status' | awk '{print $3}')
    case "$s" in ''|*[!0-9]*) ;; *) th="$s" ;; esac
  fi
  n=$((n + 1))

  c0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq 2>/dev/null)
  c4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_cur_freq 2>/dev/null)
  c7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_cur_freq 2>/dev/null)
  m0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)
  m4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_max_freq 2>/dev/null)
  m7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_max_freq 2>/dev/null)
  sk=$(zone_by_type tz_shell)
  bt=$(zone_by_type battery)
  cm=$(cpumax)
  ld=$(awk '{printf "%d", $1 * 100}' /proc/loadavg 2>/dev/null)
  tr=$(tier_of)

  echo "$el,$c0,$c4,$c7,$m0,$m4,$m7,$th,$sk,$bt,$cm,$ld,$tr" >> "$OUT"
  sleep 1
done
