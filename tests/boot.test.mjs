// 纯逻辑测试：开机脚本生效判定（mock dev，不碰真实设备）
import test from "node:test";
import assert from "node:assert/strict";

import { bootScriptsStatus } from "../src/app.mjs";

function mockDev({ noticeFile = true, dmRunning = true, dmRules = 5, otaUid = 2, powerRunning = true } = {}) {
  return {
    hasRoot: () => true,
    su(cmd) {
      if (cmd.includes("90-vivo-notice-suppress.sh")) return noticeFile ? "yes" : "";
      if (cmd.includes("grep -c \"[9]1-vivo-dm-guard.sh\"")) return dmRunning ? "1" : "0";
      if (cmd.includes("grep -c REJECT")) return String(dmRules);
      if (cmd.includes("grep -c uid-owner")) return String(otaUid);
      if (cmd.includes("grep -c \"[9]9-power-unlock.sh\"")) return powerRunning ? "1" : "0";
      return "";
    },
  };
}

test("四条都在 → 4/4", () => {
  const rows = bootScriptsStatus(mockDev());
  assert.equal(rows.length, 4);
  assert.equal(rows.filter((r) => r.ok).length, 4);
});

test("ota-ban 规则不足 → 该条 FAIL（其他仍 PASS）", () => {
  const rows = bootScriptsStatus(mockDev({ otaUid: 0 }));
  const ota = rows.find((r) => r.name === "ota-ban");
  assert.equal(ota.ok, false);
  assert.equal(rows.filter((r) => r.ok).length, 3);
});

test("dm-guard 无进程且无规则 → FAIL", () => {
  const rows = bootScriptsStatus(mockDev({ dmRunning: false, dmRules: 0 }));
  const dm = rows.find((r) => r.name === "dm-guard");
  assert.equal(dm.ok, false);
});

test("power-unlock keeper 不在 → FAIL", () => {
  const rows = bootScriptsStatus(mockDev({ powerRunning: false }));
  assert.equal(rows.find((r) => r.name === "power-unlock").ok, false);
});

test("无 root → 返回 null（doctor 不显示该行）", () => {
  const dev = mockDev();
  dev.hasRoot = () => false;
  assert.equal(bootScriptsStatus(dev), null);
});
