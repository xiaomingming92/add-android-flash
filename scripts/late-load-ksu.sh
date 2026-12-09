#!/system/bin/sh
# 用临时 root 把 KSU（libksud.so）late-load 进当前内核。
# 适用：系统已解锁但没有永久 root（init_boot 未 patch）时，先拿到 KSU 的 ksu 域 root。
#
#   adb shell 'cathash_su -c /data/local/tmp/late-load-ksu.sh'
#
# 参数：KSU 管理器的包名，默认 me.inkdye.vivoksu（vivo 定制版）
PKG="${1:-me.inkdye.vivoksu}"

KS=$(find /data/app -name 'libksud.so' -path "*${PKG}*" 2>/dev/null | head -n 1)
echo "pkg=$PKG"
echo "ksud=$KS"

if [ -z "$KS" ]; then
  echo "[x] 没找到 libksud.so（检查 KSU 是否安装）"
  exit 1
fi

cp "$KS" /data/local/tmp/ksud
chmod 755 /data/local/tmp/ksud
ls -l /data/local/tmp/ksud

/data/local/tmp/ksud late-load --allow-shell --package-name "$PKG" 2>&1
echo "late-load rc=$?"
