// 交互模型：动词、参数、确认、退出码。只调用控制函数，不碰设备。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as app from "./app.mjs";
import { KIT } from "./app.mjs";
import { Device } from "./device.mjs";
import { planVendorBoot } from "./strategy.mjs";
import { log } from "./util.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_INIT_BOOT = path.join(KIT, "08-root-flash", "init_boot_ksu_vivo.img");
const STOCK_INIT_BOOT = path.join(KIT, "01-stock", "init_boot_stock_6675f5c7.img");

export const VERBS = ["status", "verify", "gate", "flash", "upgrade", "lk", "restore", "ota-prepare", "ota-finish", "perf", "doctor", "assets", "ota-ban"];

const HELP = `add-flash —— PD2509 升级保 root

用法:
  add-flash <动词> [选项]

动词:
  status   只读：设备/构建/槽 + 两槽 init_boot/lk 哈希与判定
  verify   只读：判定当前是否可安全重启（需要 root）
  gate     重启前闸门：读会话钉，判 lk / init_boot / misc（需要 root）
  flash    刷活动槽 init_boot（fastbootd），然后重启并验证 root
  restore  活动槽写回原厂 init_boot（撤销 root）
  upgrade  把 root 写进对槽（OTA 目标槽），不重启
  lk       把 lk 写进指定槽（搬根，高危）
  ota-prepare 升级前：解析目标槽 + 写会话钉 + 备份 misc + 起 LK 守护
  ota-finish  升级后：取 init_boot → ksud boot-patch → 写回 → 闸门
  perf     性能上限 + 温控适配：perf status | perf on | perf off
  doctor   只读自检：环境 / kit / 设备 / 运营商 DM / 开机脚本（--fix 重启掉线的 keeper）
  assets   列出设备侧冗余副本与索引（自救时看这个）
  ota-ban  阻断系统更新检查：ota-ban on | off | status | install

选项:
  --image <file>    镜像（flash 默认 kit 的 KSU 版；upgrade 建议传目标版本）
  --target <other|a|b>  ota-prepare / upgrade / lk 的目标槽（默认 other）
  --lk-source <active|file>  LK 来源（ota-prepare 默认 active；lk 默认 file）
  --kind <minor|minor+lk|major>  upgrade 的升级类型（major 直接退出 4）
  --expect-init-boot <file>  gate 用：init_boot_a 必须精确等于这个文件
  --yes             跳过确认
  --dry-run         只检查，不写设备
  --force           越过 WARN 级判定

退出码: 0 成功 / 1 失败 / 2 用法或前置不满足 / 3 危险（拒绝执行） / 4 未实现
`;

function findTool(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const cand = [
    path.join(KIT, "06-nebumtk", "platform-tools", exe),
    path.join(KIT, "tools", "platform-tools", exe),
  ];
  for (const c of cand) if (fs.existsSync(c)) return c;
  return name; // 交给 PATH
}

const BOOL = new Set(["yes", "dry-run", "force", "help", "h"]);

function parse(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h") { flags.help = true; continue; }
    if (a.startsWith("--")) {
      let [k, v] = a.slice(2).split("=");
      if (v === undefined && !BOOL.has(k) && i + 1 < argv.length && !argv[i + 1].startsWith("-")) {
        v = argv[++i];
      }
      flags[k] = v === undefined ? true : v;
      continue;
    }
    rest.push(a);
  }
  return { verb: rest[0], flags, rest };
}

/** 兼容旧命令行：--verify / --upgrade / --restore / 裸 --image。 */
function legacy(argv) {
  if (!argv.length || argv[0] === "-h" || argv[0] === "--help") return ["--help"];
  if (VERBS.includes(argv[0])) return argv;
  if (argv.includes("--verify")) return ["verify", ...argv.filter((a) => a !== "--verify")];
  if (argv.includes("--upgrade")) {
    const out = ["upgrade", ...argv.filter((a) => a !== "--upgrade")];
    const i = out.indexOf("--slot");
    if (i >= 0 && i + 1 < out.length) {
      out[i] = "--target";
      if (out[i + 1] === "active") out[i + 1] = "other";
    }
    return out;
  }
  if (argv.includes("--restore")) return ["restore", ...argv.filter((a) => a !== "--restore")];
  return ["flash", ...argv];
}

export async function main(argv0 = process.argv.slice(2)) {
  const argv = legacy([...argv0]);
  const { verb, flags, rest } = parse(argv);

  if (flags.help || !verb) {
    console.log(HELP);
    return flags.help ? 0 : 2;
  }
  if (!VERBS.includes(verb)) {
    log(`[x] 未知动词: ${verb}`);
    console.log(HELP);
    return 2;
  }
  // 用法错误在设备发现之前判定：没有真机也要能测
  if (verb === "gate" && flags.target !== undefined) {
    log("[x] gate 只认会话钉，不接受 --target；要换目标请重跑 ota-prepare");
    return 2;
  }
  if (verb === "ota-prepare" && flags.target !== undefined && !["other", "a", "b"].includes(String(flags.target))) {
    log(`[x] --target 只能是 other/a/b（收到 ${flags.target}）`);
    return 2;
  }

  const target = String(flags.target ?? "other");
  const force = Boolean(flags.force);
  const lkSource = String(flags["lk-source"] ?? (verb === "lk" ? "file" : "active"));
  if (!["active", "file"].includes(lkSource)) {
    log(`[x] --lk-source 只能是 active/file（收到 ${lkSource}）`);
    return 2;
  }

  // 跨大版本不给设备动作：在设备发现之前就明确拒绝（退出 4）
  const kind = String(flags.kind ?? "minor");
  if (verb === "upgrade") {
    if (!["minor", "minor+lk", "major"].includes(kind)) {
      log(`[x] --kind 只能是 minor/minor+lk/major（收到 ${kind}）`);
      return 2;
    }
    if (kind === "major") {
      try {
        planVendorBoot();
      } catch (e) {
        log(`[x] ${e.message}`);
        return 4;
      }
    }
  }

  const adb = findTool("adb");
  const fb = findTool("fastboot");
  if (verb === "doctor") {
    return app.cmdDoctor({ adb, fastboot: fb, nodeVersion: process.versions.node, fix: Boolean(flags.fix) });
  }
  const dev = Device.discover(adb, fb);
  if (!dev) {
    log("[x] 没有找到设备（adb / fastboot 都没有）");
    return 1;
  }
  // 序列号不打印：issue 里贴输出时不应泄露设备标识
  log(`设备 : ${dev.mode}（serial 已隐藏）`);

  const ctx = app.preflight(dev, Boolean(flags.yes), Boolean(flags["dry-run"]));
  if (verb === "assets") return app.cmdAssets(ctx);
  if (verb === "ota-ban") return app.cmdOtaBan(ctx, String(flags.action ?? rest[1] ?? "status"));
  if (verb === "status") return app.cmdStatus(ctx);
  if (verb === "verify") return app.cmdVerify(ctx);
  if (verb === "gate") return app.cmdGate(ctx, flags["expect-init-boot"]);
  if (verb === "ota-prepare") {
    if (lkSource === "file") {
      if (!flags.image) {
        log("[x] --lk-source file 需要 --image（要搬的是哪个 lk 镜像）");
        return 2;
      }
      const lkPath = path.resolve(String(flags.image));
      if (!fs.existsSync(lkPath)) {
        log(`[x] 找不到镜像: ${lkPath}`);
        return 1;
      }
      const lkImage = app.loadImage(lkPath, "lk");
      log(`镜像 : ${lkImage.name}  ${lkImage.size} B  ${lkImage.digest.slice(0, 16)}…`);
      return app.cmdOtaPrepare(ctx, target, "file", lkImage, force);
    }
    return app.cmdOtaPrepare(ctx, target, "active", null, force);
  }
  if (verb === "ota-finish") return app.cmdOtaFinish(ctx, String(flags.target ?? "a"));
  if (verb === "perf") return app.cmdPerf(ctx, String(flags.action ?? rest[1] ?? "status"));

  if (verb === "lk") {
    if (lkSource === "active") return app.cmdLk(ctx, null, target, force, "active");
    if (!flags.image) {
      log("[x] lk --lk-source file 需要 --image（要搬的是哪个 lk 镜像）");
      return 2;
    }
    const lkPath = path.resolve(String(flags.image));
    if (!fs.existsSync(lkPath)) {
      log(`[x] 找不到镜像: ${lkPath}`);
      return 1;
    }
    const lkImage = app.loadImage(lkPath, "lk");
    log(`镜像 : ${lkImage.name}  ${lkImage.size} B  ${lkImage.digest.slice(0, 16)}…`);
    return app.cmdLk(ctx, lkImage, target, force, "file");
  }

  const imagePath = path.resolve(
    String(flags.image ?? (verb === "restore" ? STOCK_INIT_BOOT : DEFAULT_INIT_BOOT))
  );
  if (!fs.existsSync(imagePath)) {
    log(`[x] 找不到镜像: ${imagePath}`);
    return 1;
  }
  const image = app.loadImage(imagePath, "init_boot");
  log(`镜像 : ${image.name}  ${image.size} B  ${image.digest.slice(0, 16)}…`);

  if (verb === "flash" || verb === "restore") return app.cmdFlash(ctx, image);
  if (verb === "upgrade") return app.cmdUpgrade(ctx, image, target, force);
  return 2;
}
