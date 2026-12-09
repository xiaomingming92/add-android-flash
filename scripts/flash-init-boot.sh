#!/system/bin/sh
# 把已 patch 的 init_boot 直接写进当前槽的 init_boot 分区（root 下 dd，无需 fastbootd）。
#   adb shell 'su -c /data/local/tmp/flash-init-boot.sh'
IMG=/data/local/tmp/ksu_out/kernelsu_patched_20261209_030639.img
PART=/dev/block/by-name/init_boot_a

echo "img=$IMG"
echo "part=$PART"
[ -f "$IMG" ] || { echo "[x] 镜像不存在"; exit 1; }

# 写前：把目标槽现状记一份（原厂 29.10 应等于 de03cbe2…）
echo "before:"; sha256sum "$PART"

dd if="$IMG" of="$PART" bs=1M conv=fsync
echo "dd rc=$?"

echo "after:"
sha256sum "$IMG" "$PART"
