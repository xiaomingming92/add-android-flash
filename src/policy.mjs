// 策略裁决：纯判据 + 政策表。不持实例、不缓存证据、不执行过程。
import { ALLOW, STOP, WARN, makeVerdict } from "./model.mjs";

export class Policy {
  constructor(known) { this._known = { ...known }; }

  classify(digest) {
    if (!digest) return "读不到";
    for (const [label, d] of Object.entries(this._known)) {
      if (d && d === digest) return label;
    }
    return "未知";
  }

  judge(part, digest) {
    const label = this.classify(digest);
    if (part.startsWith("lk")) {
      if (label === "lk_stock") return makeVerdict(part, digest, label, STOP, "解锁态 + 原厂 LK = 起不来（INC-001）");
      if (label === "未知" || label === "读不到") return makeVerdict(part, digest, label, WARN, "不是已知补丁版，可能是目标版本原厂 LK");
      return makeVerdict(part, digest, label, ALLOW, "补丁版");
    }
    if (part.startsWith("init_boot")) return makeVerdict(part, digest, label, ALLOW, "只影响 root，不影响开机");
    if (label === "读不到") return makeVerdict(part, digest, label, STOP, "读不到哈希（权限或分区名错）");
    return makeVerdict(part, digest, label, ALLOW, "");
  }

  /**
   * 关系判定：目标槽 LK 是否等于源槽 LK。
   * 已知哈希只是"额外标签"；判据是关系（Spec §3）。
   */
  judgeLk(part, digest, ctx = {}) {
    const { sourceDigest = null, unlocked = true, isSource = false } = ctx;
    const label = this.classify(digest);
    if (unlocked === false) return makeVerdict(part, digest, label, STOP, "设备已回锁（flash.locked≠0）");
    if (!digest) return makeVerdict(part, digest, label, STOP, "读不到摘要（分区名错或权限不足）");
    if (isSource) return makeVerdict(part, digest, "运行中", ALLOW, "源槽 LK，按运行态采信");
    if (digest === sourceDigest) return makeVerdict(part, digest, "与源一致", ALLOW, "与源槽 LK 一致");
    if (label === "lk_stock") return makeVerdict(part, digest, label, STOP, "解锁态 + 原厂 LK = 起不来（INC-001）");
    return makeVerdict(part, digest, label, WARN, "不是源槽 LK，可能是目标版本原厂 LK");
  }

  exitCode(verdicts) {
    return verdicts.some((v) => v.decision === STOP) ? 3 : 0;
  }

  known() { return { ...this._known }; }
}
