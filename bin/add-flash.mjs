#!/usr/bin/env node
// add-flash 入口（npm bin）
//
// 运行时由 Volta pin 在 Node 26（package.json: volta.node = 26.13.1）
// 低于 26 只告警；ADDFLASH_STRICT_NODE=1 时硬失败。
//
// 安装后可直接用：
//   add-flash status | verify | flash | restore | upgrade | lk
//   npx @add-coder/add-flash verify

const major = Number(process.versions.node.split(".")[0]);
if (major < 26) {
  const msg = `[warn] 本项目 pin 在 Node 26（volta.node = 26.13.1），当前 v${process.versions.node}`;
  if (process.env.ADDFLASH_STRICT_NODE === "1") {
    console.error(msg);
    console.error("       ADDFLASH_STRICT_NODE=1 已开启强制校验，退出。");
    process.exit(1);
  }
  console.error(`${msg}；功能不依赖 26 的新特性，继续执行。`);
}

const { main } = await import("../src/cli.mjs");
process.exitCode = await main();
