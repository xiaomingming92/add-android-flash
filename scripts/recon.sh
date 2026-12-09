#!/system/bin/sh
# 解锁前基线采集（只读，不需要 root；有 root 时多采几项）
#
#   adb push scripts/recon.sh /data/local/tmp/
#   adb shell chmod 755 /data/local/tmp/recon.sh
#   adb shell sh /data/local/tmp/recon.sh > recon.txt
#
# 输出 KEY=VALUE，可直接与 docs/RECON-解锁前基线.md 的阈值表对照。
#
# 脱敏：序列号 / IMEI / MEID / Android ID 一律掩码成 "****<末4位>"。
#       本脚本不写设备、不改属性。

OUT=/sdcard/add-flash-recon.txt
[ -w /sdcard ] || OUT=/data/local/tmp/add-flash-recon.txt

mask() {
  # 完全掩码，只保留长度（不泄露任何字符）
  v="$1"
  [ -z "$v" ] && { echo ""; return; }
  n=$(printf '%s' "$v" | wc -c)
  echo "****(len=$n)"
}

part_size() {
  # 通过 by-name 符号链接找到真实块设备，读 /sys/class/block/<dev>/size（512B 扇区）
  tgt=$(readlink -f "/dev/block/by-name/$1" 2>/dev/null)
  [ -n "$tgt" ] || { echo ""; return; }
  bn=$(basename "$tgt")
  s=$(cat "/sys/class/block/$bn/size" 2>/dev/null)
  [ -n "$s" ] && echo $((s * 512)) || echo ""
}

p() { getprop "$1" 2>/dev/null; }

emit() {
  # $1 = key, $2 = value
  printf '%s=%s\n' "$1" "$2"
}

{
  echo "# add-flash recon (只读采集；序列号类已掩码)"
  echo "# date=$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo
  echo "[build]"
  emit model        "$(p ro.product.model)"
  emit device       "$(p ro.product.device)"
  emit product      "$(p ro.product.name)"
  emit hardware     "$(p ro.boot.hardware)"
  emit build_id     "$(p ro.build.display.id)"
  emit incremental  "$(p ro.build.version.incremental)"
  emit security     "$(p ro.build.version.security_patch)"
  emit sdk          "$(p ro.build.version.sdk)"
  emit fingerprint  "$(p ro.build.fingerprint)"
  emit kernel       "$(uname -r)"
  emit soc          "$(p ro.soc.model)"
  echo

  echo "[boot]"
  emit slot              "$(p ro.boot.slot_suffix)"
  emit flash_locked      "$(p ro.boot.flash.locked)"
  emit verifiedbootstate "$(p ro.boot.verifiedbootstate)"
  emit vbmeta_device_state "$(p ro.boot.vbmeta.device_state)"
  emit bootloader        "$(p ro.boot.bootloader)"
  emit arb               "$(p ro.boot.arb)"; echo "# 注：ARB 等级设备属性通常不暴露，只能从固件 metadata.pb 读（见文档 §2）"
  emit hw_country        "$(p ro.boot.product.hardware.sku)"
  echo "[boot] fastboot 变量（需在 bootloader/fastbootd 下另跑，见文档）"
  echo

  echo "[ids 已脱敏]"
  emit serialno_masked   "$(mask "$(p ro.serialno)")"
  emit boot_serialno     "$(mask "$(p ro.boot.serialno)")"
  emit android_id        "$(mask "$(settings get secure android_id 2>/dev/null)")"
  echo

  echo "[root / security]"
  if command -v su >/dev/null 2>&1; then
    emit su_path "$(command -v su)"
    emit su_uid  "$(su -c id 2>/dev/null | tr ' ' '_')"
  else
    emit su_path "(none)"
    emit su_uid  "(none)"
  fi
  emit selinux "$(getenforce 2>/dev/null)"
  emit ksu_prop "$(p ro.kernelsu.version)"
  echo

  echo "[storage]"
  emit by_name_count "$(ls /dev/block/by-name 2>/dev/null | wc -l)"
  for part in super lk_a lk_b init_boot_a init_boot_b boot_a boot_b vbmeta_a; do
    emit "part_${part}_bytes" "$(part_size "$part")"
  done
  echo

  echo "[thermal / perf]"
  emit thermal_zones "$(ls -d /sys/class/thermal/thermal_zone* 2>/dev/null | wc -l)"
  for pol in 0 4 7; do
    emit "cpu${pol}_hwmax" "$(cat /sys/devices/system/cpu/cpufreq/policy$pol/cpuinfo_max_freq 2>/dev/null)"
    emit "cpu${pol}_max"   "$(cat /sys/devices/system/cpu/cpufreq/policy$pol/scaling_max_freq 2>/dev/null)"
  done
  emit perf_node "$([ -e /proc/powerhal_cpu_ctrl/perfserv_freq ] && echo present || echo absent)"
  echo

  echo "[可选：需要 root 的哈希（没有 root 时为空）]"
  if su -c true >/dev/null 2>&1; then
    for part in lk_a lk_b init_boot_a init_boot_b; do
      emit "sha256_$part" "$(su -c "sha256sum /dev/block/by-name/$part 2>/dev/null" | awk '{print $1}')"
    done
  else
    echo "# 无 root，跳过分区哈希（这是正常的解锁前状态）"
  fi
} 2>/dev/null | tee "$OUT"

echo
echo "# 已写入: $OUT"
