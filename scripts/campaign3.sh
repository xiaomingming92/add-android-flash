#!/system/bin/sh
# v3 短验证：静置 30s -> 满载 360s -> 冷却到 600s
nohup sh /data/local/tmp/perf-probe.sh 620 >/dev/null 2>&1 &
sleep 30
nohup sh /data/local/tmp/stress.sh 360 >/dev/null 2>&1 &
wait
