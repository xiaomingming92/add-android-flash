// 纯逻辑测试：--fix 的重启计划（不碰设备、不起子进程）
import test from "node:test";
import assert from "node:assert/strict";

import { planFixes } from "../src/app.mjs";

const row = (name, ok) => ({ name, ok, detail: "" });

test("三条 keeper 掉线 → 各自给一条重启命令", () => {
  const plan = planFixes([
    row("notice-suppress", true),
    row("dm-guard", false),
    row("ota-ban", false),
    row("power-unlock", false),
  ]);
  assert.deepEqual(plan.map((p) => p.name), ["dm-guard", "ota-ban", "power-unlock"]);
  assert.ok(plan.every((p) => typeof p.cmd === "string" && p.cmd.length > 0));
});

test("全绿 → 空计划", () => {
  assert.deepEqual(planFixes([row("dm-guard", true), row("ota-ban", true), row("power-unlock", true)]), []);
});

test("notice-suppress 失败不生成命令（它没有常驻进程）", () => {
  const plan = planFixes([row("notice-suppress", false)]);
  assert.deepEqual(plan, []);
});

test("空输入不炸", () => {
  assert.deepEqual(planFixes(null), []);
  assert.deepEqual(planFixes([]), []);
});
