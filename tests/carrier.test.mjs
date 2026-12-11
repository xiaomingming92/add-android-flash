// 纯逻辑测试：运营商 DM 状态探测（mock dev，不碰真实设备）
import test from "node:test";
import assert from "node:assert/strict";

import { carrierStatus } from "../src/app.mjs";

function mockDev({ sim = "CMCC", numeric = "46007", devReg = false, systemHelper = false, perUid = "1", root = true } = {}) {
  return {
    hasRoot: () => root,
    prop(k) {
      if (k.startsWith("gsm.sim.operator.alpha")) return sim;
      if (k.startsWith("gsm.sim.operator.numeric")) return numeric;
      return "";
    },
    su(cmd) {
      if (cmd.includes("pm path com.vivo.devicereg")) return devReg ? "package:/system/app/DeviceReg/DeviceReg.apk" : "";
      if (cmd.includes("pm path com.mobiletools.systemhelper")) return systemHelper ? "package:/system/app/SystemHelper/SystemHelper.apk" : "";
      if (cmd.includes("grep -c 10146") || cmd.includes("grep -c 10101")) return perUid;
      return "";
    },
  };
}

test("已处置状态：两个组件卸载 + 规则 2 条", () => {
  const s = carrierStatus(mockDev());
  assert.equal(s.sim, "CMCC 46007");
  assert.equal(s.devReg, false);
  assert.equal(s.systemHelper, false);
  assert.equal(s.rules, 2);
});

test("复活状态：组件被重新装上时要能看见", () => {
  const s = carrierStatus(mockDev({ devReg: true, systemHelper: true, perUid: "0" }));
  assert.equal(s.devReg, true);
  assert.equal(s.systemHelper, true);
  assert.equal(s.rules, 0);
});

test("规则被清空时 rules=0（doctor 会提示不足）", () => {
  assert.equal(carrierStatus(mockDev({ perUid: "0" })).rules, 0);
});

test("无 root → 返回 null（doctor 不显示该行）", () => {
  assert.equal(carrierStatus(mockDev({ root: false })), null);
});
