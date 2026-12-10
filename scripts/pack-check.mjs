// 发布前自检（替代 npm pack --dry-run：本机没有 npm 也能跑）
//
//   node scripts/pack-check.mjs
//
// 检查：package.json 必备字段、bin/src 存在、files 列表里没有塞进大文件、
// 以及「打包后会进 tarball 的文件」清单与总大小。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const problems = [];
const want = ["name", "version", "license", "type", "engines", "bin", "files", "repository"];
for (const k of want) if (!pkg[k]) problems.push(`缺少字段: ${k}`);

if (pkg.type !== "module") problems.push("type 必须是 module（ESM）");
if (!pkg.volta?.node) problems.push("缺少 volta.node（Node 版本 pin）");
if (!pkg.engines?.node) problems.push("缺少 engines.node");

for (const [name, rel] of Object.entries(pkg.bin ?? {})) {
  if (!fs.existsSync(path.join(ROOT, rel))) problems.push(`bin ${name} 指向的文件不存在: ${rel}`);
}

const collect = (rel) => {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) { problems.push(`files 里的路径不存在: ${rel}`); return []; }
  const st = fs.statSync(abs);
  if (st.isFile()) return [rel];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) =>
    collect(path.join(rel, d.name).split(path.sep).join("/")));
};

const shipped = (pkg.files ?? []).flatMap(collect);
let total = 0;
for (const rel of shipped) total += fs.statSync(path.join(ROOT, rel)).size;

const MAX = 512 * 1024;
for (const rel of shipped) {
  const size = fs.statSync(path.join(ROOT, rel)).size;
  if (size > MAX) problems.push(`文件过大（>${MAX / 1024} KB）: ${rel} ${(size / 1024).toFixed(0)} KB`);
}

// 发布包不得包含二进制（与仓库 CI 的二进制扫描对齐）
const BIN_EXT = /\.(img|apk|ko|so|zip|exe|dll|pyd)$/i;
for (const rel of shipped) {
  if (BIN_EXT.test(rel)) problems.push(`发布包不得包含二进制: ${rel}`);
}

console.log(`package : ${pkg.name}@${pkg.version}`);
console.log(`bin     : ${Object.keys(pkg.bin ?? {}).join(", ")}`);
console.log(`files   : ${shipped.length} 个文件，${(total / 1024).toFixed(1)} KB`);
for (const rel of shipped) console.log("  " + rel);

if (problems.length) {
  console.error("\n[FAIL]");
  for (const p of problems) console.error("  - " + p);
  process.exit(1);
}
console.log("\n[OK] 可以 npm publish");
