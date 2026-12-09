#!/usr/bin/env node
// 构建 npm 发布用的 tarball（纯 Node，不依赖 npm / 系统 tar）。
//
//   node scripts/pack-tarball.mjs
//   → dist/add-coder-add-flash-<version>.tgz
//
// 规则对齐 npm pack：
//   - 文件集合 = package.json 的 files 字段 + package.json/README/LICENSE/NOTICE
//   - tar 内一律带 package/ 前缀（npm registry 的期望布局）
//   - ustar 头 + gzip（zlib），不引入任何第三方依赖
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const DIST = path.join(ROOT, "dist");
const tgz = path.join(DIST, `${pkg.name.replace("@", "").replace("/", "-")}-${pkg.version}.tgz`);

const ALWAYS = ["package.json", "README.md", "LICENSE"];
const OPTIONAL = ["NOTICE.md"];

function collect(entry) {
  const abs = path.join(ROOT, entry);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [entry];
  const out = [];
  for (const name of fs.readdirSync(abs)) {
    const rel = path.join(entry, name);
    const s = fs.statSync(path.join(ROOT, rel));
    if (s.isDirectory()) out.push(...collect(rel));
    else out.push(rel);
  }
  return out;
}

/** ustar 512 字节头 */
function tarHeader(name, size, mode = 0o644) {
  const b = Buffer.alloc(512);
  const str = (s, off, len) => b.write(s.slice(0, len - 1), off, "utf8");
  const oct = (n, off, len) => {
    const s = n.toString(8).padStart(len - 1, "0") + "\0";
    b.write(s, off, "ascii");
  };
  str(name, 0, 100);
  oct(mode, 100, 8);
  oct(0, 108, 8);            // uid
  oct(0, 116, 8);            // gid
  oct(size, 124, 12);
  oct(Math.floor(Date.now() / 1000), 136, 12);
  b.write("        ", 148, "ascii"); // checksum 占位
  b.write("0", 156, "ascii");        // typeflag: file
  str("ustar", 257, 6);
  b.write("00", 263, "ascii");
  let sum = 0;
  for (const byte of b) sum += byte;
  b.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
  return b;
}

const files = [...new Set([...ALWAYS, ...OPTIONAL, ...(pkg.files ?? [])].flatMap(collect))].sort();

const chunks = [];
for (const rel of files) {
  const abs = path.join(ROOT, rel);
  const data = fs.readFileSync(abs);
  const name = "package/" + rel.split(path.sep).join("/");
  const isBin = rel.startsWith("bin" + path.sep) || rel.startsWith("scripts" + path.sep);
  chunks.push(tarHeader(name, data.length, isBin ? 0o755 : 0o644));
  chunks.push(data);
  const pad = (512 - (data.length % 512)) % 512;
  if (pad) chunks.push(Buffer.alloc(pad));
}
chunks.push(Buffer.alloc(1024)); // 结束块：两个全零块

const tar = Buffer.concat(chunks);
const gz = zlib.gzipSync(tar, { level: 9 });

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.writeFileSync(tgz, gz);

console.log(`[OK] ${path.relative(ROOT, tgz)}`);
console.log(`     文件 ${files.length} 个 / tar ${(tar.length / 1024).toFixed(1)} KB / gz ${(gz.length / 1024).toFixed(1)} KB`);
for (const f of files) console.log("     " + f);
