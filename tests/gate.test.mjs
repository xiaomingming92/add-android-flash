// 纯逻辑测试：init_boot 就绪判据（不碰设备、不起子进程）
import test from "node:test";
import assert from "node:assert/strict";

import { judgeInitBoot } from "../src/app.mjs";

const STOCK = "cc".repeat(32);
const KSU = "dd".repeat(32);

test("给了期望镜像：相等才 PASS", () => {
  assert.equal(judgeInitBoot(KSU, { expectDigest: KSU, expectName: "ksu.img" }).ok, true);
  assert.equal(judgeInitBoot(STOCK, { expectDigest: KSU, expectName: "ksu.img" }).ok, false);
  assert.equal(judgeInitBoot(null, { expectDigest: KSU, expectName: "ksu.img" }).ok, false);
});

test("没有期望镜像但有原厂基准：不等于原厂才 PASS", () => {
  assert.equal(judgeInitBoot(KSU, { stockDigest: STOCK }).ok, true);
  assert.equal(judgeInitBoot(STOCK, { stockDigest: STOCK }).ok, false);
  assert.equal(judgeInitBoot(null, { stockDigest: STOCK }).ok, false);
});

test("基准缺失：必须 FAIL 并提示改用 --expect-init-boot（防止静默放行）", () => {
  const v = judgeInitBoot(KSU, { stockDigest: null });
  assert.equal(v.ok, false);
  assert.match(v.note, /--expect-init-boot/);
});
