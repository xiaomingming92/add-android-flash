// 关键算法：幂等写、投影渲染、退出码。纯逻辑，可离线测试。
import { ALLOW, STOP } from "./model.mjs";
import { log, short, table } from "./util.mjs";

/** 幂等写：内容已一致则跳过。返回 written / skipped / failed。 */
export function ensurePartition(writer, part, image) {
  const cur = writer.sha256(part);
  if (cur === image.digest) {
    log(`    [skip] ${part} 已是目标内容（${short(cur)}）`);
    return "skipped";
  }
  log(`    [write] ${part}  ${short(cur)} -> ${short(image.digest)}`);
  return writer.write(part, image) ? "written" : "failed";
}

export function renderVerify(snapshot, verdicts) {
  log(`设备      : ${snapshot.serial}`);
  log(`构建      : ${snapshot.build}`);
  log(`活动槽    : _${snapshot.slot}    flash.locked=${snapshot.locked}`);
  log("");
  const rows = verdicts.map((v) => [v.part, short(v.digest), v.label, v.decision, v.reason]);
  log(table(rows, ["分区", "哈希", "标签", "决策", "理由"]));
}

export const exitCodeOf = (verdicts) => (verdicts.some((v) => v.decision === STOP) ? 3 : 0);

/** 纯判据：摘要是否就是源槽 LK（搬根成功的判据）。 */
export const sameAsSource = (digest, sourceDigest) => Boolean(digest) && digest === sourceDigest;

/** 设备侧资产索引路径（冗余副本的清单，便于自救时判断该 dd 哪个）。 */
export const ASSET_INDEX_PATH = "/data/local/tmp/add-flash-assets.json";

/**
 * 纯判据：把一条资产记录并入索引（同一 file 覆盖，其余按路径排序）。
 * 索引存在设备上，所以字段要能自证：分区名、槽、构建、sha256、时间。
 */
export function mergeAssetIndex(prev, entry, meta = {}) {
  const before = Array.isArray(prev?.files) ? prev.files : [];
  const files = before.filter((f) => f && f.file !== entry.file);
  files.push(entry);
  files.sort((a, b) => String(a.file).localeCompare(String(b.file)));
  return {
    generatedAt: meta.now || new Date().toISOString(),
    build: meta.build || prev?.build || "",
    slot: meta.slot || prev?.slot || "",
    files,
  };
}

export function summarize(verdicts) {
  if (verdicts.some((v) => v.decision === STOP)) return "STOP：有槽处于不可安全重启的状态";
  if (verdicts.some((v) => v.decision !== ALLOW)) return "WARN：可继续但需显式确认";
  return "ALLOW：状态正常";
}
