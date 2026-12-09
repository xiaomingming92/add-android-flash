// 从 vivo OTA 包里取出指定分区的镜像（尝试 brotli / zstd / deflate）
//
//   node scripts/extract-partition.mjs <update-full.zip> init_boot [out.img]
//
// payload.bin 在 zip 里是 stored（未压缩），payload.bin 起始于文件偏移 61。
import fs from "node:fs";
import zlib from "node:zlib";
import { createHash } from "node:crypto";

const [zipPath, partName, outPath] = process.argv.slice(2);
if (!zipPath || !partName) {
  console.error("用法: node scripts/extract-partition.mjs <update-full.zip> <partition> [out.img]");
  process.exit(2);
}

const PAYLOAD_START = 61; // zip 本地头 + 文件名，TimePod 日志与自解析一致

const fd = fs.openSync(zipPath, "r");
const readAt = (pos, len) => {
  const buf = Buffer.alloc(len);
  const n = fs.readSync(fd, buf, 0, len, PAYLOAD_START + pos);
  return buf.subarray(0, n);
};

const head = readAt(0, 24);
if (head.toString("latin1", 0, 4) !== "CrAU") throw new Error("payload magic 不对");
const manifestSize = Number(head.readBigUInt64BE(12)); // magic4 + version8 + manifest_size8 + sig4
const manifest = readAt(24, manifestSize);

// --- 极简 protobuf 解析 ---
function* fields(buf) {
  let i = 0;
  const varint = () => {
    let r = 0, s = 0, x;
    do { x = buf[i++]; r |= (x & 0x7f) << s; s += 7; } while (x & 0x80);
    return r;
  };
  while (i < buf.length) {
    const key = varint();
    const fn = key >>> 3, wt = key & 7;
    let v;
    if (wt === 0) v = varint();
    else if (wt === 2) { const n = varint(); v = buf.subarray(i, i + n); i += n; }
    else if (wt === 5) { v = buf.subarray(i, i + 4); i += 4; }
    else if (wt === 1) { v = buf.subarray(i, i + 8); i += 8; }
    else throw new Error("wire type " + wt);
    yield [fn, wt, v];
  }
}

let target = null;
for (const [fn, wt, v] of fields(manifest)) {
  if (fn !== 13 || wt !== 2) continue;
  let name = null, size = 0;
  const ops = [];
  for (const [f2, w2, v2] of fields(v)) {
    if (f2 === 1 && w2 === 2) name = v2.toString("utf8");
    else if (f2 === 7 && w2 === 2) {
      for (const [f3, , v3] of fields(v2)) if (f3 === 1) size = v3;
    } else if (f2 === 8 && w2 === 2) {
      const op = { type: 0, off: 0, len: 0 };
      for (const [f3, , v3] of fields(v2)) {
        if (f3 === 1) op.type = v3;
        else if (f3 === 2) op.off = v3;
        else if (f3 === 3) op.len = v3;
      }
      ops.push(op);
    }
  }
  if (name === partName) { target = { name, size, ops }; break; }
}

if (!target) throw new Error(`包里没有分区 ${partName}`);

console.log(`分区 ${target.name}: size=${target.size} ops=${target.ops.length} types=${[...new Set(target.ops.map(o => o.type))]}`);

const chunks = [];
for (const op of target.ops) {
  const data = readAt(op.off, op.len);
  if (op.type === 14 || op.type === 8) {
    const tries = [
      ["brotli", () => zlib.brotliDecompressSync(data)],
      ["zstd", () => (zlib.zstdDecompressSync ? zlib.zstdDecompressSync(data) : null)],
      ["deflate", () => zlib.inflateSync(data)],
      ["gzip", () => zlib.gunzipSync(data)],
    ];
    let ok = null;
    for (const [name, fn] of tries) {
      try {
        const out = fn();
        if (out && out.length) { ok = [name, out]; break; }
      } catch { /* next */ }
    }
    if (!ok) throw new Error(`op type ${op.type} 解不开（试过 brotli/zstd/deflate/gzip）`);
    console.log(`op type ${op.type}: ${op.len} -> ${ok[1].length} B  (${ok[0]})`);
    chunks.push(ok[1]);
  } else if (op.type === 0) {
    console.log(`op type 0: ${op.len} B (raw)`);
    chunks.push(data);
  } else {
    throw new Error(`未处理的 op type ${op.type}`);
  }
}

const img = Buffer.concat(chunks);
console.log(`拼出 ${img.length} B，期望 ${target.size}`);
const sha = createHash("sha256").update(img).digest("hex");
console.log("sha256 =", sha);

if (outPath) {
  fs.writeFileSync(outPath, img);
  console.log("written ->", outPath);
}
fs.closeSync(fd);
