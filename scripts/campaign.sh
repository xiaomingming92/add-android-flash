#!/system/bin/sh
# 一轮测量：静止 60s -> 满载 480s -> 冷却到 900s
# 用法： su -c "nohup sh campaign.sh >/dev/null 2>&1 &"

nohup sh /data/local/tmp/perf-probe.sh 900 >/dev/null 2>&1 &
sleep 60
nohup sh /data/local/tmp/stress.sh 480 >/dev/null 2>&1 &
wait
