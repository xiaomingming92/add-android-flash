#!/system/bin/sh
# 满载耐久测试：全核压满 + 采样频率/上限/温控/温度。
#
#   adb shell 'su -c "/data/local/tmp/stress.sh 360"'
#
# 输出 CSV：/data/local/tmp/perf-stress.csv
# 列：t	cur0	cur4	cur7	max0	max4	max7	thermal	zone_max	batt
DUR="${1:-360}"
OUT=/data/local/tmp/perf-stress.csv

echo -e "t\tcur0\tcur4\tcur7\tmax0\tmax4\tmax7\tthermal\tzone_max\tbatt" > "$OUT"

N=$(nproc 2>/dev/null || echo 8)
i=0
while [ "$i" -lt "$N" ]; do
  sha256sum /dev/zero >/dev/null 2>&1 &
  i=$((i+1))
done

start=$(date +%s)
while :; do
  now=$(date +%s)
  el=$((now - start))
  [ "$el" -ge "$DUR" ] && break

  c0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq 2>/dev/null)
  c4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_cur_freq 2>/dev/null)
  c7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_cur_freq 2>/dev/null)
  m0=$(cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq 2>/dev/null)
  m4=$(cat /sys/devices/system/cpu/cpufreq/policy4/scaling_max_freq 2>/dev/null)
  m7=$(cat /sys/devices/system/cpu/cpufreq/policy7/scaling_max_freq 2>/dev/null)
  st=$(dumpsys thermalservice 2>/dev/null | grep -m1 "Thermal Status" | awk '{print $3}')
  zmax=$(cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | sort -n | tail -1)
  bt=$(cat /sys/class/power_supply/battery/temp 2>/dev/null)

  echo "$el	$c0	$c4	$c7	$m0	$m4	$m7	$st	$zmax	$bt" >> "$OUT"
  sleep 2
done

pkill -f "sha256sum /dev/zero" 2>/dev/null
echo "done" >> "$OUT"
