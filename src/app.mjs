// 控制函数：编排 preflight → judge → plan → execute → recheck。不含业务规则。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as strategy from "./strategy.mjs";
import { ASSET_INDEX_PATH, ensurePartition, exitCodeOf, renderVerify, summarize } from "./algorithms.mjs";
import { Device } from "./device.mjs";
import { FastbootIO, PartitionIO } from "./partitions.mjs";
import { Policy } from "./policy.mjs";
import { confirm, log, sha256File, short, table } from "./util.mjs";
import { run } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * 找 kit 目录（解锁套件：01-stock / 02-custom / 06-nebumtk...）。
 *
 * 作为 npm 包安装时，kit 不在包里，所以要靠 ADDFLASH_KIT 指过去：
 *   - 优先 ADDFLASH_KIT
 *   - 否则从 src/ 逐级向上找含 01-stock 或 02-custom 的目录
 *   - 都找不到就退回包根（此时哈希库为空，判定会全部为「未知」）
 */
function resolveKit() {
  const env = process.env.ADDFLASH_KIT;
  if (env && fs.existsSync(env)) return path.resolve(env);
  let dir = HERE;
  for (let i = 0; i < 8; i++) {
    for (const cand of [path.join(dir, "kit"), dir]) {
      if (fs.existsSync(path.join(cand, "01-stock")) || fs.existsSync(path.join(cand, "02-custom"))) {
        return cand;
      }
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return path.resolve(HERE, "..");
}

export const KIT = resolveKit();
export const KIT_FOUND = fs.existsSync(path.join(KIT, "01-stock")) || fs.existsSync(path.join(KIT, "02-custom"));

function knownDigests() {
  const files = {
    init_boot_stock: path.join(KIT, "01-stock", "init_boot_stock_6675f5c7.img"),
    init_boot_ksu19: path.join(KIT, "02-custom", "init_boot_ksu_vivo.img"),
    lk_stock: path.join(KIT, "01-stock", "lk_stock_aeaf7699.img"),
    lk_xingc: path.join(KIT, "02-custom", "lk_xingc_748a4e10.img"),
  };
  const out = {};
  for (const [k, v] of Object.entries(files)) {
    if (fs.existsSync(v)) out[k] = sha256File(v);
  }
  return out;
}

export function loadImage(file, kind) {
  return { path: file, digest: sha256File(file), size: fs.statSync(file).size, kind, name: path.basename(file) };
}

export const preflight = (dev, assumeYes, dryRun) =>
  ({ dev, policy: new Policy(knownDigests()), assumeYes, dryRun });

const collectVerdicts = (ctx, snap) => {
  const list = [];
  for (const name of ["a", "b"]) {
    for (const part of [`init_boot_${name}`, `lk_${name}`]) {
      list.push(ctx.policy.judge(part, digestOf(snap, part)));
    }
  }
  return list;
};

const digestOf = (snap, part) => {
  for (const s of Object.values(snap.slots)) if (part in s.digests) return s.digests[part];
  return null;
};

// --------------------------------------------------------------------------
/** 读 package.json 里的期望 Node 版本（volta.node 优先，其次 engines）。 */
export function readExpectedNode() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    return pkg?.volta?.node || pkg?.engines?.node || "26";
  } catch {
    return "26";
  }
}

/**
 * 纯判据：由开机脚本状态得出"该重启哪些 keeper"。
 * 只处理有常驻进程的三条；notice-suppress 是一次性写 prop，没有可重启的东西。
 */
export function planFixes(rows) {
  const CMD = {
    "dm-guard": "setsid sh /data/adb/service.d/91-vivo-dm-guard.sh >/dev/null 2>&1 &",
    "ota-ban": "setsid sh /data/adb/vivo-ota-ban.sh on >/dev/null 2>&1 &",
    "power-unlock": "setsid sh /data/adb/service.d/99-power-unlock.sh >/dev/null 2>&1 &",
  };
  return (rows || [])
    .filter((r) => r && !r.ok && CMD[r.name])
    .map((r) => ({ name: r.name, cmd: CMD[r.name] }));
}

/** 同步等待（给刚拉起的 keeper 一点时间落规则）。 */
const sleepSync = (ms) => {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* ignore */ }
};

/**
 * 只读探测：四条开机脚本是否"真的生效"。
 * 判据是"效果在不在"，不是"文件在不在"。
 */
export function bootScriptsStatus(dev) {
  if (!dev || !dev.hasRoot()) return null;
  const out = [];
  const exists = (p) => dev.su(`[ -f ${p} ] && echo yes`).includes("yes");
  const running = (pat) => {
    const n = dev.su(`ps -A -o ARGS | grep -c "${pat}"`).trim();
    return n !== "" && n !== "0";
  };
  const count = (cmd) => Number(dev.su(cmd).trim()) || 0;

  out.push({ name: "notice-suppress", ok: exists("/data/adb/service.d/90-vivo-notice-suppress.sh"), detail: "文件在" });

  const dmRules = count("iptables -w -S OUTPUT | grep -c REJECT");
  out.push({ name: "dm-guard", ok: running("[9]1-vivo-dm-guard.sh") || dmRules > 0, detail: `REJECT ${dmRules} 条` });

  const otaRules = count("iptables -w -S OUTPUT | grep -c uid-owner") + count("ip6tables -w -S OUTPUT | grep -c uid-owner");
  out.push({ name: "ota-ban", ok: otaRules >= 4, detail: `uid-owner ${otaRules} 条` });

  out.push({ name: "power-unlock", ok: running("[9]9-power-unlock.sh"), detail: "keeper" });
  return out;
}

/**
 * 只读探测：运营商 DM 链状态。
 *   SIM：当前插的哪家卡
 *   DeviceReg：按 SIM 拉取运营商 DM 应用的组件（应卸载）
 *   SystemHelper：执行 DM 指令的组件（应卸载）
 *   rules：iptables 里对 10101/10146 的封禁条数（应 >= 2）
 */
export function carrierStatus(dev) {
  if (!dev || !dev.hasRoot()) return null;
  const prop = (k) => {
    try { return String(dev.prop(k) || "").trim(); } catch { return ""; }
  };
  const sim = prop("gsm.sim.operator.alpha") || prop("gsm.operator.alpha");
  const numeric = prop("gsm.sim.operator.numeric") || prop("gsm.operator.numeric");
  const installed = (pkg) => {
    try { return String(dev.su(`pm path ${pkg}`)).includes("package:"); } catch { return false; }
  };
  // UID 会随「恢复出厂/重装」变化（实测 devicereg 从 10101 变 10103），
  // 所以按包名动态取 UID，再用该 UID 数规则。
  const uidOf = (pkg) => {
    try {
      const out = String(dev.su(`pm list packages -U -u | grep -F 'package:${pkg} '`));
      const m = out.match(/uid:(\d+)/);
      return m ? m[1] : null;
    } catch { return null; }
  };
  const count = (uid) => {
    if (!uid) return 0;
    try { return Number(String(dev.su(`iptables -w -S OUTPUT | grep -c ${uid}`)).trim()) || 0; } catch { return 0; }
  };
  const devRegUid = uidOf("com.vivo.devicereg");
  const sysHelperUid = uidOf("com.mobiletools.systemhelper");
  const rules = count(devRegUid) + count(sysHelperUid);
  return {
    sim: [sim, numeric].filter(Boolean).join(" "),
    devReg: installed("com.vivo.devicereg"),
    systemHelper: installed("com.mobiletools.systemhelper"),
    rules,
  };
}

/** 只读自检：环境 / kit / 已知哈希库 / 设备 / 动词×依赖。不写设备、不需要 root。 */
export function cmdDoctor(env = {}) {
  const adb = env.adb || "adb";
  const fb = env.fastboot || "fastboot";
  const node = env.nodeVersion || process.versions.node;
  const major = Number(String(node).split(".")[0]);
  const expected = env.expectedNode || readExpectedNode();
  const known = knownDigests();
  const knownCount = Object.keys(known).length;

  const adbProbe = run(adb, ["version"], { timeout: 8000 }).status === 0;

  let dev = null;
  try { dev = Device.discover(adb, fb); } catch { /* 探测失败不中断自检 */ }

  const rows = [
    ["node", `${node}${major >= 26 ? "" : `（要求 ≥26，当前 ${major}）`}`],
    ["node 来源", `运行时的 node —— Volta pin 只在仓库目录内生效；全局安装后用的是系统 node（期望 ${expected}）`],
    ["adb", `${adb}${adbProbe ? "" : "（不可用）"}`],
    ["fastboot", fb],
    ["kit", KIT_FOUND ? KIT : `缺失（找 ${KIT}；可用 ADDFLASH_KIT 指定）`],
    ["已知哈希库", knownCount ? `${knownCount} 条` : "空（判定降级为关系判定）"],
    ["设备", dev ? `${dev.mode}（serial 已隐藏）` : "未连接"],
  ];
  if (dev && dev.hasRoot()) {
    try {
      const cs = carrierStatus(dev);
      if (cs) {
        const bad = [];
        if (cs.devReg) bad.push("DeviceReg 仍在");
        if (cs.systemHelper) bad.push("SystemHelper 仍在");
        if (cs.rules < 2) bad.push("封禁规则不足");
        rows.push([
          "运营商 DM",
          `${cs.sim || "无 SIM"} · DeviceReg ${cs.devReg ? "在" : "已卸载"} · SystemHelper ${cs.systemHelper ? "在" : "已卸载"} · 规则 ${cs.rules}${bad.length ? `（${bad.join("，")}）` : ""}`,
        ]);
      }
    } catch {
      rows.push(["运营商 DM", "读取失败（不影响其它检查）"]);
    }
    try {
      let bs = bootScriptsStatus(dev);
      const fixed = [];
      if (bs && env.fix) {
        for (const f of planFixes(bs)) {
          try { dev.su(f.cmd); fixed.push(f.name); } catch { /* 单条失败不影响其它 */ }
        }
        if (fixed.length) {
          sleepSync(1500);
          bs = bootScriptsStatus(dev) || bs;
        }
      }
      if (bs) {
        const ok = bs.filter((b) => b.ok).length;
        const bad = bs.filter((b) => !b.ok).map((b) => b.name);
        const suffix = [];
        if (bad.length) suffix.push(`未生效：${bad.join(", ")}`);
        if (fixed.length) suffix.push(`已修复：${fixed.join(", ")}`);
        rows.push(["开机脚本", `${ok}/${bs.length} 生效${suffix.length ? `（${suffix.join("；")}）` : ""}`]);
      }
    } catch {
      rows.push(["开机脚本", "读取失败（不影响其它检查）"]);
    }
    try {
      const idx = new PartitionIO(dev).readIndex();
      const n = Array.isArray(idx?.files) ? idx.files.length : 0;
      rows.push(["设备侧资产", n ? `${n} 份可自救副本（add-flash assets 查看）` : "无（跑 ota-prepare 会生成）"]);
    } catch {
      rows.push(["设备侧资产", "读取失败（不影响其它检查）"]);
    }
  }
  if (dev && dev.mode === "adb") {
    rows.push(["活动槽", `_${dev.activeSlot()}`]);
    rows.push(["flash.locked", dev.prop("ro.boot.flash.locked")]);
  }

  log(table(rows, ["项目", "值"]));
  if (env.fix && dev && dev.hasRoot()) log("（--fix 只会重启有常驻进程的 keeper，不改任何配置）");
  log("");
  log(table([
    ["doctor", "无", "可用"],
    ["status", "设备", dev ? "可用" : "缺设备"],
    ["verify", "设备 + root", dev ? "需要 root" : "缺设备"],
    ["ota-prepare", "设备 + root", dev ? "需要 root" : "缺设备"],
    ["gate", "设备 + root + 会话钉", dev ? "需要 root" : "缺设备"],
    ["upgrade", "设备 + root + --image", dev ? "需要 root" : "缺设备"],
    ["lk", "设备 + root（+ --image）", dev ? "需要 root" : "缺设备"],
    ["flash / restore", "设备 + --image", dev ? "需要镜像" : "缺设备"],
    ["ota-finish", "设备 + root", dev ? "需要 root" : "缺设备"],
    ["perf", "设备 + root", dev ? "需要 root" : "缺设备"],
    ["ota-ban", "设备 + root", dev ? "需要 root（on/off）" : "缺设备"],
    ["assets", "设备 + root", dev ? "需要 root" : "缺设备"],
  ], ["动词", "依赖", "状态"]));

  return major >= 26 && adbProbe ? 0 : 2;
}

export function cmdStatus(ctx) {
  const writer = new PartitionIO(ctx.dev);
  const snap = ctx.dev.snapshot(writer);
  const verdicts = collectVerdicts(ctx, snap);
  renderVerify(snap, verdicts);
  log("");
  log(summarize(verdicts));
  return 0;
}

export function cmdVerify(ctx) {
  if (!ctx.dev.hasRoot()) {
    log("[x] verify 需要 root（su -c id 没有 uid=0）");
    return 2;
  }
  const writer = new PartitionIO(ctx.dev);
  const snap = ctx.dev.snapshot(writer);
  const verdicts = collectVerdicts(ctx, snap);
  renderVerify(snap, verdicts);
  log("");
  log(summarize(verdicts));
  return exitCodeOf(verdicts);
}

function prepareTarget(ctx, targetArg) {
  const cur = ctx.dev.activeSlot();
  if (cur !== "a" && cur !== "b") {
    log("[x] 读不到当前活动槽");
    return null;
  }
  let target = targetArg;
  if (!target || target === "active") target = cur;
  else if (target === "other") target = cur === "a" ? "b" : "a";
  if (target === cur) {
    log(`[x] 目标槽 _${target} 就是活动槽 —— 升级写的是对槽（--target other）`);
    return null;
  }
  return [cur, target];
}

function gate(ctx, part, digest, force) {
  const v = ctx.policy.judge(part, digest);
  log(`目标 ${v.part}  ${short(v.digest)}  ${v.label}  ${v.decision}`);
  if (v.decision === "STOP") { log(`[STOP] ${v.reason}`); return false; }
  if (v.decision === "WARN" && !force) { log(`[WARN] ${v.reason}；确认继续请加 --force`); return false; }
  return true;
}

export function cmdUpgrade(ctx, image, targetArg, force) {
  if (!ctx.dev.hasRoot()) { log("[x] upgrade 需要 root（su -c id 没有 uid=0）"); return 2; }
  const pair = prepareTarget(ctx, targetArg);
  if (!pair) return 2;
  const [cur, target] = pair;
  const writer = new PartitionIO(ctx.dev);
  log(`活动槽 _${cur}  →  目标槽 _${target}`);
  if (!gate(ctx, `lk_${target}`, writer.sha256(`lk_${target}`), force)) return 3;
  if (!gate(ctx, `init_boot_${target}`, writer.sha256(`init_boot_${target}`), true)) return 3;

  const plan = strategy.planInitBoot(image, target);
  log(`方案: ${plan.name}`);
  for (const s of plan.steps) log(`  - ${s.kind} ${s.partition ?? ""} ${s.note ?? ""}`);
  if (ctx.dryRun) { log("[dry-run] 不写设备"); return 0; }
  if (!confirm(`把 ${image.name} 写入 init_boot_${target}？`, ctx.assumeYes)) return 2;

  const r = ensurePartition(writer, plan.steps[0].partition, image);
  if (r === "failed") return 1;
  log("");
  const rc = cmdVerify(ctx);
  log("");
  log(rc === 0 ? "[OK] 已就绪（未重启）；重启前可再跑一次 verify" : "[WARN] 复核未通过，别重启");
  return rc === 0 ? 0 : 3;
}

export function cmdLk(ctx, image, targetArg, force, lkSource = "file") {
  if (!ctx.dev.hasRoot()) { log("[x] lk 需要 root"); return 2; }
  const pair = prepareTarget(ctx, targetArg);
  if (!pair) return 2;
  const [cur, target] = pair;
  const writer = new PartitionIO(ctx.dev);
  log(`活动槽 _${cur}  →  目标槽 _${target}（搬根）`);

  if (lkSource === "active") {
    const sourceDigest = writer.sha256(`lk_${cur}`);
    const unlocked = ctx.dev.prop("ro.boot.flash.locked") === "0";
    const targetDigest = writer.sha256(`lk_${target}`);
    const v = ctx.policy.judgeLk(`lk_${target}`, targetDigest, { sourceDigest, unlocked });
    log(`目标 lk_${target}  ${short(targetDigest)}  ${v.label}  ${v.decision}`);
    if (v.decision === "STOP") { log(`[STOP] ${v.reason}`); return 3; }
    if (v.decision === "WARN" && !force) { log(`[WARN] ${v.reason}；确认继续请加 --force`); return 2; }
    if (ctx.dryRun) { log(`[dry-run] 将把 lk_${cur} 复制到 lk_${target}`); return 0; }
    if (!confirm(`把 lk_${cur} 直接复制到 lk_${target}（高危）？`, ctx.assumeYes)) return 2;
    if (!writer.copy(`lk_${cur}`, `lk_${target}`)) return 1;
    const rc = cmdVerify(ctx);
    return rc === 0 ? 0 : 3;
  }

  if (!gate(ctx, `lk_${target}`, writer.sha256(`lk_${target}`), force)) return 3;
  if (ctx.dryRun) { log("[dry-run] 不写设备"); return 0; }
  if (!confirm(`把 ${image.name} 写入 lk_${target}（高危）？`, ctx.assumeYes)) return 2;
  const r = ensurePartition(writer, `lk_${target}`, image);
  if (r === "failed") return 1;
  const rc = cmdVerify(ctx);
  return rc === 0 ? 0 : 3;
}

export function cmdFlash(ctx, image) {  if (image.size > 8 * 1024 * 1024) { log("[x] 镜像大于 init_boot 分区容量"); return 1; }
  if (ctx.dryRun) { log("[dry-run] 不刷设备"); return 0; }
  if (!confirm(`刷活动槽 init_boot（${image.name}）并重启？`, ctx.assumeYes)) return 2;
  ctx.dev.reboot("fastboot");
  const fb = new FastbootIO(ctx.dev);
  if (!fb.isFastbootd()) {
    log("[x] 没进 fastbootd；手动：音量下+电源 → fastboot reboot fastboot");
    return 1;
  }
  if (!fb.flash("init_boot", image)) return 1;
  fb.reboot();
  if (!ctx.dev.reconnect()) { log("[x] 重启后设备未回来"); return 1; }
  const ident = ctx.dev.su("id");
  log(`su -c id : ${ident}`);
  return ident.includes("uid=0") ? 0 : 3;
}

/**
 * 目标槽与会话钉。
 *
 * 槽位由设备事实推导（不靠人/agent 记），并在 prepare 时写进设备端钉；
 * gate 只读钉——否则重启后 other 会翻面，闸门会把旧槽看成目标槽。
 */
const PIN_DIR = "/data/adb/add-flash";
const PIN_PATH = `${PIN_DIR}/session.json`;

/** 纯判据：活动槽 + 意图 → 目标槽。 */
export function resolveTarget(active, arg) {
  if (active !== "a" && active !== "b") return { error: "读不到当前活动槽（ro.boot.slot_suffix）" };
  const want = arg ?? "other";
  if (want === "other") return { source: active, target: active === "a" ? "b" : "a" };
  if (want !== "a" && want !== "b") return { error: `--target 只能是 other/a/b（收到 ${want}）` };
  if (want === active) return { error: `目标槽 _${want} 就是活动槽；升级写的是对槽` };
  return { source: active, target: want };
}

export function parsePin(text) {
  try {
    const p = JSON.parse(String(text ?? ""));
    if (!p || (p.sourceSlot !== "a" && p.sourceSlot !== "b")) return null;
    if (p.targetSlot !== "a" && p.targetSlot !== "b") return null;
    if (typeof p.sourceLkDigest !== "string" || !/^[0-9a-f]{64}$/.test(p.sourceLkDigest)) return null;
    return p;
  } catch {
    return null;
  }
}

/** 会话钉有效期：超过就要求重跑 prepare，避免陈旧钉误判窗口仍开。 */
export const PIN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** 纯判据：钉 + 现状 → 窗口是否还开着（含时效）。 */
export function pinWindow(pin, active, sourceDigest, now = Date.now()) {
  if (!pin) return { ok: false, reason: "没有会话钉（先跑 add-flash ota-prepare）" };
  const started = Date.parse(pin.startedAt ?? "");
  if (!Number.isFinite(started)) {
    return { ok: false, reason: "会话钉缺少有效 startedAt（旧版本生成），请重跑 ota-prepare" };
  }
  if (now - started > PIN_MAX_AGE_MS) {
    return { ok: false, reason: "会话钉已过期（超过 24h），请重跑 ota-prepare" };
  }
  if (active !== pin.sourceSlot) {
    return { ok: false, reason: `活动槽已从 _${pin.sourceSlot} 变成 _${active}，窗口已关闭` };
  }
  if (sourceDigest !== pin.sourceLkDigest) {
    return { ok: false, reason: "源槽 LK 摘要与钉不一致（源根已被替换）" };
  }
  return { ok: true, reason: "" };
}

function readPin(ctx) {
  return parsePin(ctx.dev.su(`cat ${PIN_PATH} 2>/dev/null`));
}

function writePin(ctx, pin) {
  const tmp = path.join(os.tmpdir(), `add-flash-pin-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify(pin, null, 2), "utf8");
  try {
    const pushed = run(ctx.dev.adb, ["-s", ctx.dev.serial, "push", tmp, "/data/local/tmp/add-flash-pin.json"], {
      timeout: 30_000,
    });
    if (pushed.status !== 0) return false;
    const out = ctx.dev.su(
      `mkdir -p ${PIN_DIR} && cp /data/local/tmp/add-flash-pin.json ${PIN_PATH} && chmod 600 ${PIN_PATH} && cat ${PIN_PATH}`
    );
    return parsePin(out) !== null;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

/**
 * 纯判据：init_boot 是否就绪。
 *
 * 三种情形必须分开，否则"基准缺失"会静默放行：
 *   ① 给了期望镜像 → 精确比对；
 *   ② 没给期望镜像但有原厂基准 → 只要不等于原厂即可（只能证明"不是原厂"）；
 *   ③ 连原厂基准都没有 → 无法判定，要求显式给 --expect-init-boot。
 */
export function judgeInitBoot(digest, { stockDigest = null, expectDigest = null, expectName = "" } = {}) {
  if (expectDigest) {
    if (!digest) return { ok: false, note: `读不到摘要（应为 ${expectName}）` };
    return { ok: digest === expectDigest, note: `必须等于 ${expectName}` };
  }
  if (!stockDigest) {
    return { ok: false, note: "缺少原厂基准哈希：用 --expect-init-boot <KSU init_boot> 精确比对" };
  }
  if (!digest) return { ok: false, note: "读不到摘要" };
  return {
    ok: digest !== stockDigest,
    note: digest !== stockDigest
      ? "已不是原厂（只能证明这一点；要确认是 KSU 版请用 --expect-init-boot）"
      : "仍是原厂 init_boot",
  };
}

/**
 * 重启前闸门：只认 prepare 留下的会话钉。
 *
 *   ① 窗口还开着：活动槽 == pin.source，源 LK 摘要未变
 *   ② lk_<target> == 源 LK 摘要（搬根成功）
 *   ③ init_boot_<target> 已就绪（给了 --expect-init-boot 就精确比对）
 *   ④ /sdcard/misc_before_ota.img 存在（槽位标记的退路）
 */
export function cmdGate(ctx, expectInitBootPath) {
  if (!ctx.dev.hasRoot()) {
    log("[x] gate 需要 root");
    return 2;
  }
  const writer = new PartitionIO(ctx.dev);
  const known = ctx.policy.known();

  const pin = readPin(ctx);
  const active = ctx.dev.activeSlot();
  const sourceDigest = pin ? writer.sha256(`lk_${pin.sourceSlot}`) : null;
  const win = pinWindow(pin, active, sourceDigest);
  if (!win.ok) {
    log(`[NO-GO] ${win.reason}`);
    if (!pin) log("       → 先跑 add-flash ota-prepare --target other");
    return 3;
  }

  const lk = writer.sha256(`lk_${pin.targetSlot}`);
  const ib = writer.sha256(`init_boot_${pin.targetSlot}`);

  const rows = [];
  const lkOk = lk === pin.sourceLkDigest;
  rows.push([`lk_${pin.targetSlot}`, short(lk), lkOk ? "PASS" : "FAIL", "必须等于源槽 LK 摘要（搬根）"]);

  const want = expectInitBootPath ? sha256File(path.resolve(expectInitBootPath)) : null;
  const ibJudge = judgeInitBoot(ib, {
    stockDigest: known.init_boot_stock ?? null,
    expectDigest: want,
    expectName: expectInitBootPath ? path.basename(expectInitBootPath) : "",
  });
  const ibOk = ibJudge.ok;
  const ibNote = ibJudge.note;
  rows.push([`init_boot_${pin.targetSlot}`, short(ib), ibOk ? "PASS" : "FAIL", ibNote]);

  const miscBackup = "/sdcard/misc_before_ota.img";
  const miscOk = ctx.dev.su(`[ -s ${miscBackup} ] && echo yes`).includes("yes");
  rows.push(["misc 备份", miscOk ? miscBackup : "(缺失)", miscOk ? "PASS" : "FAIL", "槽位标记的退路"]);
  rows.unshift(["会话钉", `_${pin.sourceSlot} → _${pin.targetSlot}`, "PASS", "gate 只认钉"]);

  log("");
  log(table(rows, ["检查项", "当前值", "结论", "要求"]));
  log("");

  const allOk = lkOk && ibOk && miscOk;
  if (allOk) {
    log("[GO] 窗口开着、目标槽就绪，可以重启");
    return 0;
  }
  log("[NO-GO] 先修上面的 FAIL，再重启：");
  if (!lkOk) log(`       lk_${pin.targetSlot} 与源不一致 → 重跑 ota-prepare（守护应在安装期把它改回）`);
  if (!ibOk) log(`       init_boot_${pin.targetSlot} 未就绪 → add-flash upgrade --target ${pin.targetSlot} --image <KSU init_boot> --yes`);
  if (!miscOk) log("       misc 未备份 → su -c 'dd if=/dev/block/by-name/misc of=/sdcard/misc_before_ota.img bs=4096'");
  return 3;
}

// --------------------------------------------------------------------------
// OTA workflow（解锁机专用：见 docs/WORKFLOW-解锁机的定制升级.md）
// --------------------------------------------------------------------------

const ROOT = path.resolve(HERE, "..");

function push(ctx, localPath, remotePath) {
  const r = run(ctx.dev.adb, ["-s", ctx.dev.serial, "push", localPath, remotePath], { timeout: 120_000 });
  if (r.status !== 0) log(`    [warn] push 失败 ${localPath}: ${r.out}`);
  return r.status === 0;
}

/** 升级前：解析目标槽 → 取件 → 写会话钉 → 备份 misc → 起 LK 守护。 */
export function cmdOtaPrepare(ctx, targetArg = "other", lkSource = "active", image = null, force = false) {
  if (!ctx.dev.hasRoot()) {
    log("[x] ota-prepare 需要 root（当前系统还没有 root）");
    return 2;
  }
  const active = ctx.dev.activeSlot();
  const resolved = resolveTarget(active, targetArg);
  if (resolved.error) {
    log(`[x] ${resolved.error}`);
    return 2;
  }
  const { source, target } = resolved;
  const writer = new PartitionIO(ctx.dev);

  let sourceDigest = null;
  if (lkSource === "active") {
    if (ctx.dryRun) {
      sourceDigest = writer.sha256(`lk_${source}`);
    } else {
      const ex = writer.extract(source);
      if (!ex.ok) {
        log(`[x] 自取件失败：${ex.reason}`);
        return 1;
      }
      sourceDigest = ex.digest;
    }
  } else {
    if (!image) {
      log("[x] --lk-source file 缺 --image");
      return 2;
    }
    sourceDigest = image.digest;
    if (!ctx.dryRun && !push(ctx, image.path, "/data/local/tmp/lk_source.img")) {
      log("[x] 推送 LK 镜像失败");
      return 1;
    }
  }
  if (!sourceDigest) {
    log(`[x] 读不到 lk_${source} 摘要（无 root 或分区名不对）`);
    return 2;
  }

  log(`活动槽 _${source}  →  目标槽 _${target}`);
  log(`源 LK ${short(sourceDigest)}（${lkSource === "active" ? "自取件" : "文件"}）`);

  const unlocked = ctx.dev.prop("ro.boot.flash.locked") === "0";
  const srcVerdict = ctx.policy.judgeLk(`lk_${source}`, sourceDigest, {
    sourceDigest,
    unlocked,
    isSource: true,
  });
  if (srcVerdict.decision === "STOP") {
    log(`[STOP] ${srcVerdict.reason}`);
    return 3;
  }
  if (srcVerdict.decision === "WARN" && !force) {
    log(`[WARN] ${srcVerdict.reason}`);
    return 2;
  }

  const pin = {
    sourceSlot: source,
    targetSlot: target,
    sourceLkDigest: sourceDigest,
    startedAt: new Date().toISOString(),
  };

  if (ctx.dryRun) {
    log(`[dry-run] 将写钉 ${PIN_PATH}`);
    log("[dry-run] 不备份、不起守护");
    return 0;
  }

  if (!writePin(ctx, pin)) {
    log(`[x] 写会话钉失败（${PIN_DIR} 不可写？）`);
    return 1;
  }
  log(`会话钉 → ${PIN_PATH}  PASS`);

  ctx.dev.su("dd if=/dev/block/by-name/misc of=/sdcard/misc_before_ota.img bs=4096");
  const miscOk = ctx.dev.su("[ -s /sdcard/misc_before_ota.img ] && echo yes").includes("yes");
  log(`misc 备份 → /sdcard/misc_before_ota.img  ${miscOk ? "PASS" : "FAIL"}`);

  const watchPushed = push(ctx, path.join(ROOT, "scripts", "lk-watch.sh"), "/data/adb/lk-watch.sh");
  ctx.dev.su("chmod 755 /data/adb/lk-watch.sh");
  ctx.dev.su(`nohup sh /data/adb/lk-watch.sh ${target} /data/local/tmp/lk_source.img >/dev/null 2>&1 &`);
  const running = ctx.dev
    .su(`ps -A -o ARGS | grep "lk-watch.sh ${target}" | grep -v grep | wc -l`)
    .trim();
  const watcherOk = running !== "" && running !== "0";
  log(`LK 守护（lk_${target}）→ ${watcherOk ? "running" : "not running"}`);

  log("");
  if (miscOk && watcherOk && watchPushed) {
    log("[READY] 现在去：设置 → 系统升级 → 本地升级 → 选全量包");
    log("        装完提示重启先别点；重启前跑 add-flash gate");
    return 0;
  }
  log("[NO-GO] 先修上面 FAIL，再升级");
  return 3;
}

/** 升级后（重启、无 root 时）：取件 → ksud boot-patch → 写回 → 闸门。 */
export function cmdOtaFinish(ctx, target) {
  if (!ctx.dev.hasRoot()) {
    log("[x] ota-finish 需要 root。重启后没有 root 时，先做临时提权：");
    log("    1) preload.so --full                     → uid=0 (dumpstate)");
    log("    2) cathash_su -c scripts/late-load-ksu.sh → uid=0 (u:r:ksu:s0)");
    log("    具体见 docs/RECORD-19.11-to-29.10-升级实录.md");
    return 2;
  }
  push(ctx, path.join(ROOT, "scripts", "ota-finish.sh"), "/data/local/tmp/ota-finish.sh");
  ctx.dev.su("chmod 755 /data/local/tmp/ota-finish.sh");
  const r = ctx.dev.su(`sh /data/local/tmp/ota-finish.sh ${target}`, 300_000);
  for (const line of r.split(/\r?\n/)) if (line.trim()) log("    " + line);
  if (!/boot-patch rc=0/.test(r)) {
    log("[x] boot-patch 失败，未写回");
    return 1;
  }
  log("");
  // 重启后窗口已关：这里用 verify 复核，不再走 gate（gate 只判重启前）
  return cmdVerify(ctx);
}

/**
 * 列出设备侧冗余副本（自救时的"该 dd 哪个"）。
 * 只读：读 /data/local/tmp/add-flash-assets.json，不需要写设备。
 */
export function cmdAssets(ctx) {
  if (!ctx.dev.hasRoot()) {
    log("[x] assets 需要 root（索引在 /data/local/tmp，读取走 su）");
    return 2;
  }
  const idx = new PartitionIO(ctx.dev).readIndex();
  if (!idx || !Array.isArray(idx.files) || idx.files.length === 0) {
    log("设备上没有资产索引（先跑 add-flash ota-prepare，或手动 dump 后登记）");
    log(`索引路径: ${ASSET_INDEX_PATH}`);
    return 1;
  }
  const rows = idx.files.map((f) => [
    f.partition || "-",
    f.slot || "-",
    f.digest ? short(f.digest) : "-",
    f.size ? `${Math.round(f.size / 1024 / 1024)} MB` : "-",
    f.file,
    f.createdAt ? f.createdAt.slice(0, 19).replace("T", " ") : "-",
  ]);
  log("");
  log(`索引: ${ASSET_INDEX_PATH}`);
  log(`构建: ${idx.build || "-"}   采集时活动槽: ${idx.slot || "-"}`);
  log(table(rows, ["分区", "槽", "sha256", "大小", "文件", "登记时间"]));
  log("");
  log("自救：dd if=<文件> of=/dev/block/by-name/<分区> bs=1M conv=fsync");
  log("      例：dd if=/data/local/tmp/lk_source.img of=/dev/block/by-name/lk_a bs=1M");
  log("");
  return 0;
}

/**
 * 阻断 vivo 系统更新检查（按 UID 封出站，带 30s 自愈）。
 * on/off 后可用 status 复核规则条数。
 */
export function cmdOtaBan(ctx, action) {
  const a = String(action || "status").toLowerCase();
  if (!["on", "off", "status", "install"].includes(a)) {
    log("[x] ota-ban 只能是 on | off | status | install");
    return 2;
  }
  if (a !== "status" && !ctx.dev.hasRoot()) {
    log("[x] ota-ban on/off 需要 root");
    return 2;
  }
  if (a !== "status") {
    const script = path.join(ROOT, "scripts", "vivo-ota-ban.sh");
    if (!push(ctx, script, "/data/local/tmp/vivo-ota-ban.sh")) {
      log("[x] 推送 vivo-ota-ban.sh 失败");
      return 1;
    }
    ctx.dev.su("chmod 755 /data/local/tmp/vivo-ota-ban.sh");
  }
  const flag = a === "install" ? "--install" : a;
  const out = ctx.dev.su(`sh /data/local/tmp/vivo-ota-ban.sh ${flag}`);
  for (const line of out.split(/\r?\n/)) if (line.trim()) log("    " + line);
  log("");
  if (a === "on") log("[OK] 更新检查已阻断（守护每 30s 重放；重启后需重跑或 install）");
  if (a === "off") log("[OK] 已解除阻断");
  return 0;
}

// --------------------------------------------------------------------------
// perf：性能上限 / 温控适配（on | off | status）
// --------------------------------------------------------------------------

const PERF_NODE = "/proc/powerhal_cpu_ctrl/perfserv_freq";
const PERF_LOG = "/data/adb/power-unlock.log";
const PERF_OFF = "/data/adb/power-unlock.off";
const PERF_CONF = "/data/adb/power-policy.conf";
const PERF_SVC = "/data/adb/service.d/99-power-unlock.sh";

function readCaps(ctx) {
  return [
    ctx.dev.shell(`cat /sys/devices/system/cpu/cpufreq/policy0/scaling_max_freq`).trim(),
    ctx.dev.shell(`cat /sys/devices/system/cpu/cpufreq/policy4/scaling_max_freq`).trim(),
    ctx.dev.shell(`cat /sys/devices/system/cpu/cpufreq/policy7/scaling_max_freq`).trim(),
  ];
}

function thermalSnapshot(ctx) {
  const ts = ctx.dev.shell("dumpsys thermalservice");
  const th = (ts.match(/Thermal Status:\s*(\d+)/) || [])[1] ?? "?";
  const pick = (name) => {
    const m = ts.match(new RegExp(`mValue=([\\d.]+),\\s*mType=\\d+,\\s*mName=${name}`));
    return m ? Number(m[1]).toFixed(1) : "?";
  };
  return { th, skin: pick("SKIN"), batt: pick("BATTERY") };
}

export async function cmdPerf(ctx, action) {
  const a = String(action || "status").toLowerCase();
  if (a === "status") {
    const { th, skin, batt } = thermalSnapshot(ctx);
    const [c0, c4, c7] = readCaps(ctx);
    const running = ctx.dev.su("ps -A -o ARGS | grep -c \"[s]h /data/adb/service.d/99-power-unlock.sh\"").trim();
    const off = ctx.dev.shell(`[ -e ${PERF_OFF} ] && echo yes || echo no`).trim();
    const last = ctx.dev.su(`tail -n 5 ${PERF_LOG}`).trim().split(/\r?\n/).filter(Boolean).pop() ?? "-";
    const conf = ctx.dev.su(`[ -f ${PERF_CONF} ] && echo yes || echo no`).trim();

    // 大核：原厂上限 2.45 GHz，硬件满频 4.21 GHz
    const STOCK_BIG = 2450000;
    const HW_BIG = 4210000;
    const big = Number(c7) || 0;
    const pctOfHw = Math.round((big / HW_BIG) * 100);
    const vsStock = big >= STOCK_BIG ? `+${Math.round((big / STOCK_BIG - 1) * 100)}%` : `${Math.round((big / STOCK_BIG - 1) * 100)}%`;

    log("");
    log(table(
      [
        ["大核上限", `${(big / 1e6).toFixed(2)} GHz  （原厂 ${(STOCK_BIG / 1e6).toFixed(2)} GHz / 满频 ${(HW_BIG / 1e6).toFixed(2)} GHz）`],
        ["对照", `满频的 ${pctOfHw}%　相对原厂 ${vsStock}`],
        ["中核 / 小核", `${(Number(c4) / 1e6).toFixed(2)} / ${(Number(c0) / 1e6).toFixed(2)} GHz`],
        ["keeper", running && running !== "0" ? `running (${running})` : "not running"],
        ["关闭标记", off === "yes" ? "存在（已关闭）" : "无"],
        ["Thermal Status", th],
        ["外壳 / 电池", `${skin} C / ${batt} C`],
        ["最近一次带切换", last],
        ["配置文件", conf === "yes" ? PERF_CONF : "缺失（用内置默认）"],
      ],
      ["项目", "值"],
    ));
    log("");
    log("回退：add-flash perf off   （上限写回原厂 2.45 GHz，重启也不再自动开启）");
    log("");
    return 0;
  }

  if (!ctx.dev.hasRoot()) {
    log("[x] perf on/off 需要 root");
    return 2;
  }

  if (a === "on") {
    const ok1 = push(ctx, path.join(ROOT, "scripts", "power-unlock.sh"), "/data/local/tmp/power-unlock.sh");
    const ok2 = push(ctx, path.join(ROOT, "scripts", "power-policy.conf"), "/data/local/tmp/power-policy.conf");
    if (!ok1 || !ok2) {
      log("[x] 推送脚本/配置失败");
      return 1;
    }
    if (ctx.dryRun) {
      log("[dry-run] 不写入设备");
      return 0;
    }
    ctx.dev.su(`mkdir -p /data/adb/service.d`);
    ctx.dev.su(`cp /data/local/tmp/power-policy.conf ${PERF_CONF}`);
    ctx.dev.su(`cp /data/local/tmp/power-unlock.sh ${PERF_SVC} && chmod 755 ${PERF_SVC}`);
    ctx.dev.su(`rm -f ${PERF_OFF}`);
    ctx.dev.su("pkill -f power-unlock.sh");
    ctx.dev.su(`nohup sh ${PERF_SVC} >/dev/null 2>&1 &`);
    await new Promise((r) => setTimeout(r, 3000));
    const [c0, c4, c7] = readCaps(ctx);
    const running = ctx.dev.su("ps -A -o ARGS | grep -c \"[s]h /data/adb/service.d/99-power-unlock.sh\"").trim();
    log(`keeper : ${running && running !== "0" ? "running" : "not running"}`);
    log(`上限   : ${Number(c0) / 1e6} / ${Number(c4) / 1e6} / ${Number(c7) / 1e6} GHz`);
    log("[OK] perf 已开启（开机自启；关闭用 add-flash perf off）");
    return 0;
  }

  if (a === "off") {
    ctx.dev.su(`touch ${PERF_OFF}`);
    ctx.dev.su("pkill -f power-unlock.sh");
    ctx.dev.su(`echo "0 1500000 2100000" > ${PERF_NODE}`);
    ctx.dev.su(`echo "4 2000000 2500000" > ${PERF_NODE}`);
    ctx.dev.su(`echo "7 300000 2450000" > ${PERF_NODE}`);
    await new Promise((r) => setTimeout(r, 1000));
    const [c0, c4, c7] = readCaps(ctx);
    log(`上限已恢复原厂：${Number(c0) / 1e6} / ${Number(c4) / 1e6} / ${Number(c7) / 1e6} GHz`);
    log("[OK] perf 已关闭（标记文件存在，重启后也不会自动开启）");
    return 0;
  }

  log(`[x] 未知动作: ${action}（on | off | status）`);
  return 2;
}

