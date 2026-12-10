# Checklist: 升级玩法通用化

> **证据规范**：每项 [x] 必须附带可验证证据。不得空勾选、不得推测通过。
> - `[T]` = 测试/构建 — 证据: 命令 + 结果（如 `node --test` 16/16）
> - `[R]` = 真机运行 — 证据: 命令输出片段（脱敏，不含序列号）
> - `[E]` = 静态检查 — 证据: grep / diff 输出
> - `[H]` = 人工审阅 — 证据: 审阅结论 + 关注点
>
> **审计链**：先取证据 → 落库（`record_dev_operation`）→ 把返回的真实 cuid 写入本文件；禁止抄占位符。无数据库环境时标注"审计未接线"，不得伪造。

---

## 一、测试与构建 [T]

- [x] [T] `node --test` 22/22（现有 10 + 新增 12） — 证据: `pass 22 fail 0`（2026-12-10）|审计: 未接线（无 DATABASE_URL）
- [x] [T] `node bin/add-flash.mjs ota-prepare --lk-source x` 退出 2 — 证据: `exit=2` + "只能是 active/file"|审计: 未接线
- [x] [T] `node bin/add-flash.mjs ota-prepare --target x` 退出 2 — 证据: `exit=2` + "只能是 other/a/b"|审计: 未接线
- [x] [T] `node bin/add-flash.mjs gate --target b` 无设备时退出 2 — 证据: `exit=2` + "gate 只认会话钉"|审计: 未接线
- [x] [T] `cmdDoctor({adb:"definitely-not-adb"})` 输出环境表 + 动词×依赖表，退出 2 — 证据: `exit=2`（2026-12-10）|审计: 未接线
- [x] [T] `node bin/add-flash.mjs upgrade --kind major` 无设备时退出 4 — 证据: `exit=4` + "缺 vendor_boot 方案"|审计: 未接线
- [x] [T] `node scripts/pack-check.mjs` 输出 `[OK]` — 证据: `[OK] 可以 npm publish`|审计: 未接线
- [x] [T] `node bin/add-flash.mjs --help` 正常退出 — 证据: `exit=0`，含 doctor/--kind/退出码 4|审计: 未接线
- [x] [T] `bash -n scripts/lk-watch.sh` 通过 — 证据: `exit=0`（Git Bash）|审计: 未接线
- [x] [T] `bash tests/lk-watch.selftest.sh scripts/lk-watch.sh` 9/9（非法槽/活动槽/缺镜像/正常/回写/已在跑） — 证据: `pass=9 fail=0`（Git Bash，2026-12-10）|审计: 未接线（无 DATABASE_URL）

---

## 二、静态扫描 [E]

- [x] [E] 仓库无二进制（`git ls-files` 过滤 `img/apk/ko/so/zip/exe/dll/pyd` 为空） — 证据: 扫描空|审计: 未接线
- [x] [E] 无敏感信息（序列号形态 / `C:\Users\<name>` 路径） — 证据: `git grep` 空|审计: 未接线
- [x] [E] `gate` 不再接受 `--target`（`grep -n "target" src/cli.mjs` 核对分支） — 证据: 设备发现前判定并退出 2|审计: 未接线
- [x] [E] `lk_a` / `init_boot_a` 硬编码已从 `cmdGate` 移除 — 证据: `grep lk_a\|init_boot_a src/app.mjs` 返回空|审计: 未接线
- [x] [E] `dependencies` 仍为空 — 证据: `package.json` 只有 `devDependencies`|审计: 未接线
- [x] [E] `ota-prepare` 不再 push kit 里的 LK 镜像（默认自取件） — 证据: `grep 02-custom src/app.mjs` 仅命中 knownDigests|审计: 未接线
- [x] [E] 包根解析不再用 `KIT/..`（npm 布局下会指到包外） — 证据: `ROOT = resolve(HERE, "..")`|审计: 未接线

---

## 三、真机只读 [R]

- [ ] [R] `doctor` 输出环境表与动词×依赖表 — 证据: (待填写)|审计: (待填写)
- [ ] [R] `status` 两槽哈希与判定正常 — 证据: (待填写)|审计: (待填写)
- [ ] [R] `ota-prepare --target other --dry-run` 打印源槽/目标槽且不写设备 — 证据: (待填写)|审计: (待填写)

---

## 四、窗口判定 [R]

- [ ] [R] 正常窗口：`gate` 读钉，三项全 PASS → 退出 0 — 证据: (待填写)|审计: (待填写)
- [ ] [R] 钉缺失 → `gate` 退出 3，提示重跑 prepare — 证据: (待填写)|审计: (待填写)
- [ ] [R] 活动槽已变（重启后）→ `gate` 退出 3，提示窗口关闭 — 证据: (待填写)|审计: (待填写)
- [ ] [R] 源 LK 摘要变化 → `gate` 退出 3 — 证据: (待填写)|审计: (待填写)

---

## 五、契约与文档 [E]/[H]

- [x] [E] `upgrade --kind major` 无设备时退出 4，输出"缺 vendor_boot 方案" — 证据: `exit=4`|审计: 未接线
- [x] [E] `upgrade --kind` 非法值退出 2 — 证据: `exit=2` + "只能是 minor/minor+lk/major"|审计: 未接线
- [x] [E] README / `--help` / CONTRIBUTING 三处退出码一致含 4 — 证据: 三处均为 `0/1/2/3/4`|审计: 未接线
- [x] [H] `docs/HANDBOOK-系统升级.md` 顶部已标历史并指向 WORKFLOW + Plan — 证据: 横幅已加|审计: 未接线
- [x] [H] `ota-finish` 重启后不再调 `gate`（窗口已关），改用 `verify` — 证据: `cmdOtaFinish` 末尾 `cmdVerify`|审计: 未接线
- [ ] [H] Spec 条款 S1–S6 与实现一一对应，无未承接条款 — 证据: (待填写)|审计: (待填写)

---

## 六、发布 [T]

- [x] [T] `package.json` 版本 `0.5.0` — 证据: `version: 0.5.0`|审计: 未接线
- [ ] [T] 重建 tarball，记录 sha256 / integrity — 证据: 发布时执行（用户已说明发包不急）|审计: (待填写)
- [x] [E] 发布包不含 `*.img/*.apk/*.so`（pack-check 断言） — 证据: `pack-check` 新增断言并 [OK]|审计: 未接线
