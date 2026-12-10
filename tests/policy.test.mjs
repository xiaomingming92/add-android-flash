// 纯逻辑测试：判定策略（不碰设备、不起子进程）
import test from "node:test";
import assert from "node:assert/strict";

import { Policy } from "../src/policy.mjs";

const known = {
  lk_stock: "aa".repeat(32),
  lk_xingc: "bb".repeat(32),
  init_boot_stock: "cc".repeat(32),
  init_boot_ksu19: "dd".repeat(32),
};

test("lk 原厂 → STOP（解锁态 + 原厂 LK 起不来）", () => {
  const v = new Policy(known).judge("lk_a", known.lk_stock);
  assert.equal(v.decision, "STOP");
  assert.equal(v.label, "lk_stock");
});

test("lk 补丁 → ALLOW", () => {
  const v = new Policy(known).judge("lk_b", known.lk_xingc);
  assert.equal(v.decision, "ALLOW");
});

test("lk 未知 / 读不到 → WARN", () => {
  const p = new Policy(known);
  assert.equal(p.judge("lk_a", "ee".repeat(32)).decision, "WARN");
  assert.equal(p.judge("lk_a", null).decision, "WARN");
});

test("init_boot 任意 → ALLOW（只影响 root）", () => {
  const p = new Policy(known);
  assert.equal(p.judge("init_boot_a", known.init_boot_stock).decision, "ALLOW");
  assert.equal(p.judge("init_boot_b", "ff".repeat(32)).decision, "ALLOW");
});

test("exitCode：有 STOP 即 3", () => {
  const p = new Policy(known);
  const stop = p.judge("lk_a", known.lk_stock);
  const ok = p.judge("lk_b", known.lk_xingc);
  assert.equal(p.exitCode([ok]), 0);
  assert.equal(p.exitCode([ok, stop]), 3);
});

test("judgeLk：与源一致 → ALLOW；未知 ≠ 源 → WARN", () => {
  const p = new Policy(known);
  const src = "bb".repeat(32);
  assert.equal(p.judgeLk("lk_b", src, { sourceDigest: src, unlocked: true }).decision, "ALLOW");
  assert.equal(p.judgeLk("lk_b", "ee".repeat(32), { sourceDigest: src, unlocked: true }).decision, "WARN");
});

test("judgeLk：已知原厂 / 已回锁 / 读不到 → STOP", () => {
  const p = new Policy(known);
  const src = "bb".repeat(32);
  assert.equal(p.judgeLk("lk_b", known.lk_stock, { sourceDigest: src, unlocked: true }).decision, "STOP");
  assert.equal(p.judgeLk("lk_b", src, { sourceDigest: src, unlocked: false }).decision, "STOP");
  assert.equal(p.judgeLk("lk_b", null, { sourceDigest: src, unlocked: true }).decision, "STOP");
});

test("judgeLk：源槽是已知补丁 → ALLOW；未知 → WARN；原厂 → STOP", () => {
  const p = new Policy(known);
  const patched = known.lk_xingc;
  assert.equal(
    p.judgeLk("lk_a", patched, { sourceDigest: patched, unlocked: true, isSource: true }).decision,
    "ALLOW",
  );
  const unknown = "ee".repeat(32);
  assert.equal(
    p.judgeLk("lk_a", unknown, { sourceDigest: unknown, unlocked: true, isSource: true }).decision,
    "WARN",
  );
  assert.equal(
    p.judgeLk("lk_a", known.lk_stock, { sourceDigest: known.lk_stock, unlocked: true, isSource: true }).decision,
    "STOP",
  );
});
