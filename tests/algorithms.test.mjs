// 纯逻辑测试：幂等写 + 投影表格
import test from "node:test";
import assert from "node:assert/strict";

import { ensurePartition, exitCodeOf, summarize } from "../src/algorithms.mjs";
import { table } from "../src/util.mjs";

const img = { path: "x.img", digest: "dd".repeat(32), size: 8 * 1024 * 1024, kind: "init_boot", name: "x.img" };

test("内容已一致 → skip，不调用 write", () => {
  const w = { count: 0, sha256: () => img.digest, write: () => { w.count += 1; return true; } };
  assert.equal(ensurePartition(w, "init_boot_a", img), "skipped");
  assert.equal(w.count, 0);
});

test("内容不同 → write 一次", () => {
  const w = { count: 0, sha256: () => "cc".repeat(32), write: () => { w.count += 1; return true; } };
  assert.equal(ensurePartition(w, "init_boot_a", img), "written");
  assert.equal(w.count, 1);
});

test("write 失败 → failed", () => {
  const w = { sha256: () => "cc".repeat(32), write: () => false };
  assert.equal(ensurePartition(w, "init_boot_a", img), "failed");
});

test("表格列之间至少 2 空格，不粘连", () => {
  const t = table([["init_boot_a", "6675f5c7…", "stock", "ALLOW"]],
    ["分区", "哈希", "标签", "决策"]);
  const line = t.split("\n")[2];
  assert.ok(line.includes("init_boot_a  6675f5c7"), `粘连了: ${line}`);
  assert.ok(!/init_boot_a6675/.test(line));
});

test("summarize / exitCode 与决策一致", () => {
  assert.equal(summarize([{ decision: "ALLOW" }]), "ALLOW：状态正常");
  assert.equal(summarize([{ decision: "WARN" }]).startsWith("WARN"), true);
  assert.equal(summarize([{ decision: "STOP" }]).startsWith("STOP"), true);
  assert.equal(exitCodeOf([{ decision: "ALLOW" }]), 0);
  assert.equal(exitCodeOf([{ decision: "STOP" }]), 3);
});
