#!/usr/bin/env node
// 兼容入口：kit/tools/add-flash/add-flash.mjs → 真正实现在仓库根 src/
// 保留这个路径，是为了让 kit 内部（README、启动器）继续用原来的相对位置。
import { main } from "../../../src/cli.mjs";

process.exitCode = await main();
