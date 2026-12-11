// 设备端口：发现、属性、槽、root、fastboot。不实现业务判定。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeSlot, makeSnapshot } from "./model.mjs";
import { run } from "./util.mjs";

const ADB_STATES = new Set(["device", "unauthorized", "offline", "recovery", "sideload", "bootloader"]);
const PARTS = ["init_boot", "lk"];

export class Device {
  constructor(adb, fastboot, serial, mode) {
    this.adb = adb;
    this.fastboot = fastboot;
    this.serial = serial;
    this.mode = mode; // "adb" | "fastboot"
  }

  static adbDevices(adb) {
    const { out } = run(adb, ["devices"], { timeout: 15_000 });
    const result = {};
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2 && ADB_STATES.has(parts[1])) result[parts[0]] = parts[1];
    }
    return result;
  }

  static fastbootDevices(fb) {
    const { out } = run(fb, ["devices"], { timeout: 15_000 });
    const result = {};
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2 && parts[1] === "fastboot") result[parts[0]] = parts[1];
    }
    return result;
  }

  static discover(adb, fb) {
    const states = Device.adbDevices(adb);
    for (const [s, st] of Object.entries(states)) {
      if (st === "device") return new Device(adb, fb, s, "adb");
    }
    const first = Object.keys(states)[0];
    if (first) return new Device(adb, fb, first, "adb");
    const fbs = Device.fastbootDevices(fb);
    const f = Object.keys(fbs)[0];
    if (f) return new Device(adb, fb, f, "fastboot");
    return null;
  }

  shell(cmd, timeout = 20_000) {
    return run(this.adb, ["-s", this.serial, "shell", cmd], { timeout }).out;
  }

  su(cmd, timeout = 30_000) {
    // vivo 的 KSU 对「含管道/引号的内联 su -c」会掉进受限域（CapEff=0、iptables 拒绝），
    // 改成「推到 /data/local/tmp 的脚本 + su -c 'sh 脚本'」，权限表现稳定。
    const remote = `/data/local/tmp/add-flash-su-${process.pid}.sh`;
    const local = path.join(os.tmpdir(), `add-flash-su-${process.pid}-${Date.now()}.sh`);
    try {
      fs.writeFileSync(local, `#!/system/bin/sh\n${cmd}\n`, "utf8");
      run(this.adb, ["-s", this.serial, "push", local, remote], { timeout: 20_000 });
      run(this.adb, ["-s", this.serial, "shell", `chmod 755 ${remote}`], { timeout: 10_000 });
      return run(this.adb, ["-s", this.serial, "shell", `su -c 'sh ${remote}'`], { timeout }).out;
    } finally {
      try { fs.unlinkSync(local); } catch { /* ignore */ }
      try { run(this.adb, ["-s", this.serial, "shell", `rm -f ${remote}`], { timeout: 10_000 }); } catch { /* ignore */ }
    }
  }

  getvar(name) {
    return run(this.fastboot, ["-s", this.serial, "getvar", name], { timeout: 15_000 }).out;
  }

  prop(name) {
    return this.shell(`getprop ${name}`).trim();
  }

  hasRoot() {
    return this.su("id").includes("uid=0");
  }

  activeSlot() {
    const suffix = this.prop("ro.boot.slot_suffix");
    if (suffix === "_a" || suffix === "_b") return suffix.slice(1);
    const cur = this.prop("ro.boot.slot");
    return cur === "a" || cur === "b" ? cur : "?";
  }

  reconnect() {
    const states = Device.adbDevices(this.adb);
    if (states[this.serial] === "device") return true;
    run(this.adb, ["kill-server"], { timeout: 15_000 });
    run(this.adb, ["start-server"], { timeout: 20_000 });
    const again = Device.adbDevices(this.adb);
    for (const [s, st] of Object.entries(again)) {
      if (st === "device") { this.serial = s; return true; }
    }
    return false;
  }

  snapshot(writer) {
    const slot = this.activeSlot();
    const slots = {};
    for (const name of ["a", "b"]) {
      const digests = {};
      for (const p of PARTS) digests[`${p}_${name}`] = writer.sha256(`${p}_${name}`);
      slots[name] = makeSlot(name, name === slot, digests);
    }
    return makeSnapshot(this.serial, this.prop("ro.build.display.id"), slot,
      this.prop("ro.boot.flash.locked"), this.hasRoot(), slots);
  }

  reboot(target = "") {
    run(this.adb, ["-s", this.serial, "reboot", ...(target ? [target] : [])], { timeout: 20_000 });
  }
}
