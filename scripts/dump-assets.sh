#!/system/bin/sh
# 采集本机分区镜像 + 生成 manifest（供无法入库的二进制资产用）
#
#   adb push scripts/dump-assets.sh /data/local/tmp/
#   adb shell chmod 755 /data/local/tmp/dump-assets.sh
#   adb shell 'su -c sh /data/local/tmp/dump-assets.sh'
#   adb pull /sdcard/add-flash-assets ./assets
#
# 需要 root。每个分区都会做「设备 vs 落盘」的 sha256 对照，
# 并检查目标确实是块设备（防止 dd 写成一个普通文件）。
OUT=/sdcard/add-flash-assets
MAN="$OUT/manifest.json"

PARTITIONS="lk_a lk_b boot_a boot_b init_boot_a init_boot_b vbmeta_a vbmeta_b misc"

mkdir -p "$OUT" 2>/dev/null || {
  # 无 sdcard 写权限时退到 /data/local/tmp
  OUT=/data/local/tmp/add-flash-assets
  MAN="$OUT/manifest.json"
  mkdir -p "$OUT"
}

echo "output: $OUT"
echo "{" > "$MAN"
echo '  "generated_at": "'"$(date -u '+%Y-%m-%dT%H:%M:%SZ')"'",' >> "$MAN"
echo '  "build": "'"$(getprop ro.build.display.id)"'",' >> "$MAN"
echo '  "slot": "'"$(getprop ro.boot.slot_suffix)"'",' >> "$MAN"
echo '  "partitions": [' >> "$MAN"

first=1
for p in $PARTITIONS; do
  src="/dev/block/by-name/$p"
  [ -e "$src" ] || { echo "skip $p (不存在)"; continue; }
  if [ ! -b "$src" ]; then
    echo "skip $p (不是块设备，拒绝 dd)"
    continue
  fi

  dst="$OUT/$p.img"
  dd if="$src" of="$dst" bs=1M 2>/dev/null || { echo "dd 失败: $p"; continue; }
  h1=$(sha256sum "$src" 2>/dev/null | cut -d' ' -f1)
  h2=$(sha256sum "$dst" 2>/dev/null | cut -d' ' -f1)
  sz=$(stat -c %s "$dst" 2>/dev/null)
  ok="true"; [ "$h1" = "$h2" ] || ok="false"

  echo "  $p  size=$sz  ok=$ok  sha256=$h2"

  [ $first -eq 1 ] || echo '    ,' >> "$MAN"
  first=0
  {
    echo '    {'
    echo '      "name": "'"$p"'",'
    echo '      "size": '"$sz"','
    echo '      "sha256": "'"$h2"'",'
    echo '      "verified": '"$ok"
    echo '    }'
  } >> "$MAN"
done

echo '  ]' >> "$MAN"
echo "}" >> "$MAN"

echo "manifest: $MAN"
cat "$MAN"
