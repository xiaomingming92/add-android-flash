// I/O 原语：分区读写。所有 child_process 只允许出现在 util.mjs、device.mjs、这里。
import { log, run, short } from "./util.mjs";

export const INIT_BOOT_MAX = 8 * 1024 * 1024;
const REMOTE_TMP = "/data/local/tmp/add-flash.img";

/** 纯判据：取件结果是否可用（块设备 + 读回 == 源摘要）。 */
export const extractVerdict = (sourceDigest, readbackDigest, isBlock) => {
  if (!isBlock) return { ok: false, reason: "不是块设备（分区名不对？）" };
  if (!sourceDigest) return { ok: false, reason: "读不到源分区摘要" };
  if (readbackDigest !== sourceDigest) return { ok: false, reason: "取件读回摘要与源不一致" };
  return { ok: true, reason: "" };
};

export class PartitionIO {
  constructor(dev) { this.dev = dev; }

  isBlock(part) {
    return this.dev.su(`[ -b /dev/block/by-name/${part} ] && echo yes`).trim().endsWith("yes");
  }

  sha256(part) {
    const out = this.dev.su(`sha256sum /dev/block/by-name/${part} 2>/dev/null`);
    const m = out.match(/([0-9a-f]{64})/);
    return m ? m[1] : null;
  }

  write(part, image) {
    if (!this.isBlock(part)) {
      log(`    [x] /dev/block/by-name/${part} 不是块设备（分区名不对？）`);
      return false;
    }
    log(`    push ${image.name} -> ${REMOTE_TMP}`);
    const push = run(this.dev.adb, ["-s", this.dev.serial, "push", image.path, REMOTE_TMP], { timeout: 180_000 });
    if (push.status !== 0) {
      log(`    [x] push 失败: ${push.out}`);
      return false;
    }
    const cmd = `blockdev --setrw /dev/block/by-name/${part}; ` +
      `dd if=${REMOTE_TMP} of=/dev/block/by-name/${part} bs=1M conv=fsync; sync`;
    log(`    dd -> ${part}`);
    const r = run(this.dev.adb, ["-s", this.dev.serial, "shell", `su -c '${cmd}'`], { timeout: 180_000 });
    for (const line of r.out.split(/\r?\n/)) if (line) log(`      ${line}`);
    const got = this.sha256(part);
    log(`    读回: ${short(got)}`);
    log(`    期望: ${short(image.digest)}`);
    if (got !== image.digest) {
      log("    [x] 校验不一致 —— 不要重启");
      return false;
    }
    log("    [OK] 写后校验一致");
    return true;
  }

  /**
   * 从源槽取件到设备内文件；已存在且摘要一致则 SKIP。
   *
   * 注意：这个文件**故意不清理**——它是留在设备侧的冗余副本，
   * 出问题时可以直接 `dd` 回去自救。不要把它当"残留"删掉。
   */
  extract(slot, dest = "/data/local/tmp/lk_source.img") {
    const part = `lk_${slot}`;
    if (!this.isBlock(part)) {
      log(`    [x] /dev/block/by-name/${part} 不是块设备`);
      return { ok: false, reason: "不是块设备" };
    }
    const source = this.sha256(part);
    const existing = (this.dev.su(`sha256sum ${dest} 2>/dev/null`).match(/[0-9a-f]{64}/) || [])[0];
    if (source && existing === source) {
      log(`    [skip] ${dest} 已是源槽内容（${short(source)}）`);
      return { ok: true, digest: source, skipped: true };
    }
    log(`    dd ${part} -> ${dest}`);
    this.dev.su(`dd if=/dev/block/by-name/${part} of=${dest} bs=1M conv=fsync; sync`);
    const readback = (this.dev.su(`sha256sum ${dest} 2>/dev/null`).match(/[0-9a-f]{64}/) || [])[0];
    const v = extractVerdict(source, readback || null, true);
    if (!v.ok) {
      log(`    [x] ${v.reason}`);
      return { ok: false, reason: v.reason };
    }
    log("    [OK] 取件读回一致");
    return { ok: true, digest: readback, skipped: false };
  }

  /** 设备内直接搬运分区（不经过本地文件）。 */
  copy(srcPart, dstPart) {
    if (!this.isBlock(srcPart) || !this.isBlock(dstPart)) {
      log("    [x] 源/目标不是块设备");
      return false;
    }
    const want = this.sha256(srcPart);
    const cmd = `blockdev --setrw /dev/block/by-name/${dstPart}; ` +
      `dd if=/dev/block/by-name/${srcPart} of=/dev/block/by-name/${dstPart} bs=1M conv=fsync; sync`;
    log(`    dd ${srcPart} -> ${dstPart}`);
    this.dev.su(cmd);
    const got = this.sha256(dstPart);
    log(`    读回: ${short(got)}`);
    log(`    期望: ${short(want)}`);
    if (!want || got !== want) {
      log("    [x] 搬运后校验不一致 —— 不要重启");
      return false;
    }
    log("    [OK] 搬运校验一致");
    return true;
  }
}

export class FastbootIO {
  constructor(dev) { this.dev = dev; }

  isFastbootd() {
    return /is-userspace:\s*yes/.test(this.dev.getvar("is-userspace"));
  }

  flash(part, image) {
    log(`    fastboot flash ${part} ${image.name}`);
    const r = run(this.dev.fastboot, ["-s", this.dev.serial, "flash", part, image.path], { timeout: 180_000 });
    for (const line of r.out.split(/\r?\n/)) if (line) log(`      ${line}`);
    if (!r.out.includes("OKAY") || r.out.includes("FAILED")) {
      log("    [x] 刷入失败（bootloader 模式会报 unknown reason，必须 fastbootd）");
      return false;
    }
    return true;
  }

  reboot() {
    run(this.dev.fastboot, ["-s", this.dev.serial, "reboot"], { timeout: 30_000 });
  }
}
