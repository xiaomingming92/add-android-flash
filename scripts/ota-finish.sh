#!/system/bin/sh
# OTA 收尾（设备端）：取目标槽 init_boot -> ksud 打补丁 -> 写回。
#
#   adb shell 'su -c /data/local/tmp/ota-finish.sh a'
#
# 前提：已有 root（永久 root，或 preload + late-load 的临时 root）
T="${1:-a}"
PART_BOOT="/dev/block/by-name/init_boot_${T}"
IMG="/data/local/tmp/init_boot_${T}_stock.img"
OUT="/data/local/tmp/ksu_out_${T}"
KSUD="/data/local/tmp/ksud"

echo "target=${T}"

if [ ! -b "$PART_BOOT" ]; then
  echo "[x] $PART_BOOT 不是块设备"
  exit 1
fi

echo "--- 当前 init_boot_${T} ---"
sha256sum "$PART_BOOT"

echo "--- 取件 ---"
dd if="$PART_BOOT" of="$IMG" bs=1M
sha256sum "$IMG"

# ksud：优先用已 late-load 的那份，否则从 KSU 管理器里拷
if [ ! -x "$KSUD" ]; then
  KS=$(find /data/app -name libksud.so -path '*inkdye*' 2>/dev/null | head -n 1)
  [ -n "$KS" ] || KS=$(find /data/app -name libksud.so 2>/dev/null | head -n 1)
  if [ -z "$KS" ]; then echo "[x] 找不到 libksud.so"; exit 1; fi
  cp "$KS" "$KSUD"
  chmod 755 "$KSUD"
fi

echo "--- boot-patch ---"
rm -rf "$OUT"
mkdir -p "$OUT"
"$KSUD" boot-patch -b "$IMG" -o "$OUT"
rc=$?
echo "boot-patch rc=$rc"
[ $rc -eq 0 ] || exit $rc

PATCHED=$(ls -1 "$OUT"/*.img 2>/dev/null | head -n 1)
if [ -z "$PATCHED" ]; then echo "[x] 没有产物"; exit 1; fi
echo "patched=$PATCHED"

echo "--- 写回 ---"
dd if="$PATCHED" of="$PART_BOOT" bs=1M conv=fsync
echo "--- 校验 ---"
sha256sum "$PATCHED" "$PART_BOOT"
