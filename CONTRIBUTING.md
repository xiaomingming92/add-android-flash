# 参与贡献

这个仓库的定位是**可复现的设备改造记录 + 一个小而硬的工具**。
所以贡献约束比一般项目更严一点，请先读完再提 PR。

---

## 1. 三种贡献方式

| 方式 | 适合 | 注意 |
|---|---|---|
| **提 Issue** | 设备不兼容、行为不符预期、文档有错 | 用模板；附 `add-flash status` 输出与设备型号/固件版本 |
| **补文档** | 你复现了某个流程、发现了新坑 | 只写你**实测过**的内容，标注版本与日期 |
| **改代码** | 修 bug、加动词 | 必须先跑通 `npm test` 与 `npm run pack:check` |

---

## 2. 开发环境

```bash
# Node 26（仓库用 Volta 固定 26.13.1）
volta install node@26.13.1     # 或 nvm use 26.13.1

npm test                       # 单元测试（10 个，离线可跑）
npm run pack:check             # 检查发布包内容与体积
node bin/add-flash.mjs --help  # 冒烟
```

真机验证（可选，需要一台已解锁且已 root 的 PD2509）：

```bash
node bin/add-flash.mjs status
node bin/add-flash.mjs verify
node bin/add-flash.mjs gate
```

---

## 3. 硬性规则（PR 会被直接拒的情形）

1. **不放二进制**。`*.img`、`*.apk`、`*.ko`、`*.so`、`*.zip` 一律不进仓库，
   包括 git 历史（见 `docs/ASSETS-本地资产清单与生成方法.md`）。
2. **不放个人数据**。设备序列号、IMEI、路径里的用户名、账号信息，一律脱敏。
3. **不放第三方代码/文章全文**。引用请给链接；确需存档的先在 Issue 里说明理由。
4. **不写"未实测"的结论**。文档里的每个数字都要有来源：命令输出、日志、或实测记录。
5. **不引入运行时依赖**。工具刻意保持零依赖（只用 Node 内置模块）。

---

## 4. 代码风格

- ESM（`import`/`export`），文件后缀 `.mjs`；
- 只用 Node 内置模块（`fs` / `path` / `child_process` / `zlib` / `crypto`）；
- 动词实现放在 `src/app.mjs`，参数解析在 `src/cli.mjs`，判定规则在 `src/policy.mjs`；
- 写设备前必须经过 `policy` 判定；危险操作要 `--yes` 或交互确认；
- 错误码沿用：`0` 成功 / `1` 失败 / `2` 用法或前置不满足 / `3` 判定为危险 / `4` 未实现（跨大版本）。

文档风格：

- 中文为主，术语保留英文；
- 结论先行，随后给证据（命令 + 输出片段）；
- 失败路线也写（"试过什么、为什么不行"），这比只写成功路径更有价值。

---

## 5. 提交信息

```
<类型>: <一句话>

类型：feat / fix / docs / refactor / chore / test
```

例：

```
docs: 补 29.10 升级实测记录与哈希
fix: gate 在 init_boot 未就绪时不应返回 0
```

---

## 6. 审查流程

1. PR 必须让 CI 变绿（`npm test` + `pack:check` + 二进制扫描）；
2. 涉及设备写入的改动，需要附带**实测日志**（至少 `status` / `verify` 输出）；
3. 维护者可能会要求拆分 PR（文档与代码分开）。

---

## 7. 不接受的贡献

- "一键变砖"类自动化（批量解锁、绕过验证、盗取固件）；
- 纯营销/引流内容；
- 无法复现的"我这边好了/不好"结论。

---

## 8. 免责

贡献即表示你同意：本项目按 MIT 分发，作者不对任何设备损坏或数据丢失负责。
涉及固件/厂商二进制的部分，版权归各自权利人。
---

## 9. 发布（维护者）

```bash
# 0) 环境：Node 26（仓库 pin volta.node=26.13.1）
volta install node@26
node -v            # v26.13.1

# 1) 构建发布包（纯 Node，不依赖 npm CLI）
node scripts/pack-tarball.mjs
# → dist/add-coder-add-flash-<version>.tgz

# 2) 校验（内容 + 体积 + 无二进制）
node scripts/pack-check.mjs

# 3) 确认 scope 归属（报错说明你没这个组织的发布权）
npm whoami
npm org ls add-coder

# 4) 发布（前面的 ./ 不能省，否则 npm 会当成 GitHub 简写）
npm publish ./dist/add-coder-add-flash-0.4.0.tgz --access public

# 5) 回读校验
npm view @add-coder/add-flash version
npm view @add-coder/add-flash dist.integrity
```

### 已知坑

| 现象 | 原因 | 处理 |
|---|---|---|
| `npm error 128 ... git ls-remote ssh://git@github.com/dist/...` | 路径少了 `./`，npm 把 `dist/xxx` 当 `owner/repo` | 加 `./` 或用绝对路径 |
| `E404 Not Found - PUT .../@scope%2fpkg` | 对 scope 无发布权，或认证未完成，或 2FA 未带 OTP | `npm org ls <scope>` 验证；`--otp=<code>`；或改用 Granular Access Token |
| `EOTP` | 账号 2FA 为 auth-and-writes | 发布时加 `--otp=123456` |
| `E409` | 版本已存在 | 升版本号（改 `package.json` 后重打包） |

### 私有凭据

不要把 token 提交进仓库；用 `npm config set //registry.npmjs.org/:_authToken=...` 临时配置，
发布完 `npm config delete` 清掉。
