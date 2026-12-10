// 纯逻辑测试：目标槽解析、会话钉、窗口判定（不碰设备、不起子进程）
import test from "node:test";
import assert from "node:assert/strict";

import { parsePin, pinWindow, resolveTarget } from "../src/app.mjs";

const DIGEST = "a".repeat(64);
const OTHER = "b".repeat(64);

test("resolveTarget：other 取对槽", () => {
  assert.deepEqual(resolveTarget("a", "other"), { source: "a", target: "b" });
  assert.deepEqual(resolveTarget("b", "other"), { source: "b", target: "a" });
});

test("resolveTarget：--target 缺省按 other", () => {
  assert.deepEqual(resolveTarget("b", undefined), { source: "b", target: "a" });
});

test("resolveTarget：显式对槽照收", () => {
  assert.deepEqual(resolveTarget("a", "b"), { source: "a", target: "b" });
});

test("resolveTarget：目标是活动槽 → 错误（INV-6）", () => {
  assert.match(resolveTarget("a", "a").error, /活动槽/);
});

test("resolveTarget：非法值 / 读不到活动槽 → 错误", () => {
  assert.ok(resolveTarget("a", "x").error);
  assert.ok(resolveTarget("?", "other").error);
});

test("parsePin：合法 / 缺失 / 损坏", () => {
  const good = { sourceSlot: "a", targetSlot: "b", sourceLkDigest: DIGEST, startedAt: "2026-12-10T00:00:00Z" };
  assert.deepEqual(parsePin(JSON.stringify(good)), good);
  assert.equal(parsePin(""), null);
  assert.equal(parsePin("not json"), null);
  assert.equal(parsePin(JSON.stringify({ sourceSlot: "a", targetSlot: "b" })), null);
});

test("pinWindow：窗口开启；重启 / 源根变化 / 无钉 → 关闭", () => {
  const pin = { sourceSlot: "a", targetSlot: "b", sourceLkDigest: DIGEST, startedAt: "x" };
  assert.equal(pinWindow(pin, "a", DIGEST).ok, true);
  assert.equal(pinWindow(pin, "b", DIGEST).ok, false);
  assert.equal(pinWindow(pin, "a", OTHER).ok, false);
  assert.equal(pinWindow(null, "a", DIGEST).ok, false);
});
