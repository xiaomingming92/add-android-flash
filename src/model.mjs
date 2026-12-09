// 数据模型：事实、判定、计划。全部为不可变普通对象（Object.freeze）。
export const ALLOW = "ALLOW";
export const WARN = "WARN";
export const STOP = "STOP";

/** @typedef {{path:string, digest:string, size:number, kind:"init_boot"|"lk"}} Image */
export const makeImage = (path, digest, size, kind) => ({ path, digest, size, kind });

/** @typedef {{name:string, active:boolean, digests:Record<string,string|null>}} Slot */
export const makeSlot = (name, active, digests) => ({ name, active, digests });

/** @typedef {{serial:string, build:string, slot:string, locked:string, root:boolean, slots:Record<string,Slot>}} Snapshot */
export const makeSnapshot = (serial, build, slot, locked, root, slots) =>
  ({ serial, build, slot, locked, root, slots });

export const snapshotDigest = (snap, part) => {
  for (const s of Object.values(snap.slots)) {
    if (part in s.digests) return s.digests[part];
  }
  return null;
};

/** @typedef {{part:string, digest:string|null, label:string, decision:string, reason:string}} Verdict */
export const makeVerdict = (part, digest, label, decision, reason) =>
  ({ part, digest, label, decision, reason });

/** @typedef {{kind:string, partition?:string, image?:Image, note?:string}} Step */
export const step = (kind, partition = "", image = null, note = "") =>
  ({ kind, partition, image, note });

/** @typedef {{name:string, targetSlot:string, steps:Step[]}} Plan */
export const plan = (name, targetSlot, steps) => ({ name, targetSlot, steps });
