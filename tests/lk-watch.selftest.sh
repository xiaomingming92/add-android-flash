#!/bin/bash
# lk-watch.sh 自测（桩环境，不起真机）：验证参数化后的分支
set -u
SRC="${1:?usage: lk-watch-selftest.sh <lk-watch.sh>}"
SRC=$(cygpath -u "$SRC" 2>/dev/null || echo "$SRC")
TMP=$(mktemp -d)
BIN="$TMP/bin"; DATA="$TMP/data"; TMPD="$TMP/tmp"; DEV="$TMP/dev"
mkdir -p "$BIN" "$DATA" "$TMPD" "$DEV"

cp "$SRC" "$TMP/watch.sh"
sed -i "s|/data/adb|$DATA|g; s|/data/local/tmp|$TMPD|g; s|/dev/block/by-name|$DEV|g" "$TMP/watch.sh"

cat > "$BIN/getprop" <<'EOF'
#!/bin/sh
case "$1" in
  ro.boot.slot_suffix) echo "${ACTIVE:-_b}" ;;
  sys.boot_completed)  if [ -f "$CNT" ]; then echo 0; else : > "$CNT"; echo 1; fi ;;
  *) echo "" ;;
esac
EOF
chmod +x "$BIN/getprop"
export PATH="$BIN:$PATH"
export CNT="$TMP/cnt"

pass=0; fail=0
check() { # name expected_rc actual_rc
  if [ "$2" = "$3" ]; then echo "PASS  $1 (rc=$3)"; pass=$((pass+1));
  else echo "FAIL  $1 (expect rc=$2, got rc=$3)"; fail=$((fail+1)); fi
}

reset() { rm -f "$CNT" "$DATA"/*.pid "$DATA"/*.log "$TMPD"/*.img "$TMPD"/*.bin "$DEV"/lk_*; }

# 1) 非法槽位 → 2
reset; ACTIVE=_b sh "$TMP/watch.sh" c >/dev/null 2>&1; check "非法槽位 c" 2 $?

# 2) 目标槽 == 活动槽 → 2
reset; ACTIVE=_b sh "$TMP/watch.sh" b >/dev/null 2>&1; check "目标是活动槽 b" 2 $?

# 3) 缺镜像 → 1
reset; ACTIVE=_b sh "$TMP/watch.sh" a >/dev/null 2>&1; check "缺镜像" 1 $?

# 4) 正常：源 8KB 与 lk_a 一致 → 0，日志含 slot=a
reset; head -c 8192 /dev/zero > "$TMPD/lk_source.img"; head -c 8192 /dev/zero > "$DEV/lk_a"
ACTIVE=_b sh "$TMP/watch.sh" a >/dev/null 2>&1; rc=$?
check "正常退出" 0 "$rc"
grep -q "slot=a" "$DATA/lk-watch_a.log" 2>/dev/null && { echo "PASS  日志含 slot=a"; pass=$((pass+1)); } || { echo "FAIL  日志缺 slot=a"; fail=$((fail+1)); }

# 5) 目标被改写 → 回写补丁版
reset; head -c 8192 /dev/zero > "$TMPD/lk_source.img"; head -c 8192 /dev/zero > "$DEV/lk_a"
printf 'STOCK!!' | dd of="$DEV/lk_a" bs=1 conv=notrunc 2>/dev/null
ACTIVE=_b sh "$TMP/watch.sh" a >/dev/null 2>&1; rc=$?
check "改写后退出" 0 "$rc"
if cmp -s "$TMPD/lk_source.img" "$DEV/lk_a"; then echo "PASS  已回写源 LK"; pass=$((pass+1)); else echo "FAIL  未回写"; fail=$((fail+1)); fi
grep -q "restored" "$DATA/lk-watch_a.log" 2>/dev/null && { echo "PASS  日志含 restored"; pass=$((pass+1)); } || { echo "FAIL  日志缺 restored"; fail=$((fail+1)); }

# 6) 已有实例（PID 活着）→ 0 且不重跑
reset; head -c 8192 /dev/zero > "$TMPD/lk_source.img"; head -c 8192 /dev/zero > "$DEV/lk_a"
sleep 30 & spid=$!
echo "$spid" > "$DATA/lk-watch_a.pid"
ACTIVE=_b sh "$TMP/watch.sh" a >/dev/null 2>&1; rc=$?
check "已在跑" 0 "$rc"
kill "$spid" 2>/dev/null

echo "----"
echo "pass=$pass fail=$fail"
rm -rf "$TMP"
[ "$fail" -eq 0 ]
