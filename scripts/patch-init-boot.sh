#!/system/bin/sh
# 用 ksud 给 init_boot 打 KSU 补丁（命令行，不依赖 GUI）。
#
#   adb shell 'su -c /data/local/tmp/patch-init-boot.sh <stock.img> <outdir>'
#
# 默认：/data/local/tmp/init_boot_2910_stock.img -> /data/local/tmp/ksu_out
SRC="${1:-/data/local/tmp/init_boot_2910_stock.img}"
OUT="${2:-/data/local/tmp/ksu_out}"
KSUD="${KSUD:-/data/local/tmp/ksud}"

mkdir -p "$OUT"
echo "src=$SRC out=$OUT ksud=$KSUD"
"$KSUD" boot-patch -b "$SRC" -o "$OUT"
rc=$?
echo "boot-patch rc=$rc"
ls -l "$OUT"
sha256sum "$SRC" "$OUT"/*.img 2>/dev/null
