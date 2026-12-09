// 工具：命令执行、日志、确认、哈希、CJK 对齐。无业务知识。
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const log = (msg = "") => console.log(msg);

let tmpSeq = 0;

/**
 * 执行命令并合并 stdout/stderr。
 *
 * 正常路径用管道；某些受限环境（沙箱禁止子进程开管道）会 EPERM，
 * 此时回退成"把输出重定向到临时文件再读"，行为一致。
 */
export function run(cmd, args, { timeout = 30_000 } = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout });
  if (!r.error) {
    return { status: r.status ?? 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
  }
  if (r.error.code !== "EPERM") {
    return { status: r.error.code === "ENOENT" ? 127 : 1, out: `${cmd}: ${r.error.message}` };
  }
  const tmp = path.join(os.tmpdir(), `add-flash-${process.pid}-${tmpSeq++}.log`);
  const fd = fs.openSync(tmp, "w");
  try {
    const r2 = spawnSync(cmd, args, { stdio: ["ignore", fd, fd], timeout });
    return { status: r2.status ?? 1, out: fs.readFileSync(tmp, "utf8").trim() };
  } finally {
    fs.closeSync(fd);
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export function sha256File(file) {
  const h = createHash("sha256");
  const fd = fs.openSync(file, "r");
  const buf = Buffer.alloc(1 << 20);
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      h.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

export const short = (digest) =>
  digest ? `${digest.slice(0, 16)}…${digest.slice(-8)}` : "(读不到)";

export function confirm(prompt, assumeYes = false) {
  if (assumeYes) return true;
  if (!process.stdin.isTTY) {
    log(`${prompt} [非交互环境，默认拒绝；确认请加 --yes]`);
    return false;
  }
  process.stdout.write(`${prompt} [y/N] `);
  const buf = Buffer.alloc(64);
  try {
    const n = fs.readSync(0, buf, 0, buf.length, null);
    const ans = buf.subarray(0, n).toString("utf8").trim().toLowerCase();
    return ans === "y" || ans === "yes";
  } catch {
    return false;
  }
}

export const dispWidth = (s) =>
  [...s].reduce((w, ch) => w + (/[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/.test(ch) ? 2 : 1), 0);

export const pad = (s, width) => s + " ".repeat(Math.max(0, width - dispWidth(s)));

export function table(rows, headers) {
  const cols = headers.length;
  const widths = headers.map((h) => dispWidth(h));
  for (const r of rows) {
    for (let i = 0; i < cols; i++) widths[i] = Math.max(widths[i], dispWidth(r[i] ?? ""));
  }
  const gap = "  ";
  const out = [gap + headers.map((h, i) => pad(h, widths[i])).join(gap).trimEnd()];
  out[0] = headers.map((h, i) => pad(h, widths[i])).join(gap).trimEnd();
  out.push("-".repeat(widths.reduce((a, b) => a + b, 0) + gap.length * (cols - 1)));
  for (const r of rows) {
    out.push(Array.from({ length: cols }, (_, i) => pad(r[i] ?? "", widths[i])).join(gap).trimEnd());
  }
  return out.join("\n");
}
