# 解锁机的定制升级 workflow（vs 未解锁机的 Shark 路线）

日期：2026-12-09
背景：19.11 → 29.10 实战跑通后，把"能复现的部分"固化成流程。

---

## 1. 先分场景：锁 vs 解锁

| | **未解锁** | **已解锁（本项目）** |
|---|---|---|
| 能否写分区 | 只有 `locked→unlocked` 那一次跃迁给的写授权，重启即失效 | 补丁 LK 常驻，fastbootd 随时可写 |
| 拿 root 的手段 | 内核漏洞：Shark（按 `uname -r` 精确匹配）/ Shizuku + ADB 桥 | 直接刷 patch 过的 `init_boot`，或用 `ksud boot-patch` 生成 |
| 本质 | **一次性窗口**：漏洞利用成功就成功，失败就等下一次；系统一升级可能就失效 | **确定性**：每次都能重来，产物是文件，可校验、可回滚 |
| 谁该用 Shark | 未解锁机、临时提权、救急 | ❌ 用不上：解锁机已经有写权限，没必要搏内核 |

> 一句话：**Shark 是"没有写权限时的替代品"；解锁机有写权限，应该做流水线，而不是做漏洞利用。**

---

## 2. workflow 的四个阶段

```
A. 准备 (prepare)          当前系统有永久 root
   ├─ 备份 misc / lk / init_boot 的哈希（回滚锚点）
   ├─ 校验两槽 LK 都是补丁版（INV-1）
   └─ 启动 lk-watch（200ms），守安装窗口

B. 刷包 (install)          人/GUI：设置 → 系统升级 → 本地升级
   └─ 装完提示"立即重启"时先别点（可取消倒计时）

C. 取件 + 补 root (finish) 重启后没有 root，走临时提权
   ├─ preload.so --full          → uid=0 (dumpstate, permissive)
   ├─ libksud.so late-load       → uid=0 (u:r:ksu:s0)
   ├─ dd 出目标槽 init_boot      → 原厂镜像
   ├─ ksud boot-patch            → KSU 镜像（LKM 内置模块）
   └─ dd 写回目标槽 init_boot

D. 闸门 (gate)             重启前最后三项检查
   ├─ lk_<target> == 补丁版
   ├─ init_boot_<target> == 期望的 KSU 版
   └─ misc 备份存在
```

**为什么 C 必须走临时提权**：系统更新不注入 `init_boot`，重启后没有 root；而"取 init_boot"这一步没有 root 就做不到（`fetch` 被 vivo 阉割、包里是私有编解码）。所以"重启 → 临时提权 → 取件 → 写回"是解锁机也要走的一小段漏洞路，但**只用一次、只用来取件**。

> **⚠️ 虚拟 A/B 的硬约束**：OTA 合并完成后，**旧槽的逻辑分区会被删除**（实测 super 里只剩 `_a` 的
> system/vendor/product…）。所以"回退到 `_b`"这条路在重启进新系统之后就不存在了；
> 真正的退路只有"官方降级工具重刷旧全量包（清数据）"。
> 换句话说：**这个 workflow 只有一次机会，且不可逆**——`gate` 与 `lk-watch` 不是保险，是必需。

---

## 3. 每阶段的判据 / 产物 / 退路

| 阶段 | 判据（PASS 条件） | 产物 | 失败退路 |
|---|---|---|---|
| A. prepare | 两槽 `lk` = `748a4e10…`；`misc` 快照哈希一致；watcher 进程在 | `misc_before_ota.img`、`lk-watch.log` | `ota-guard -Mode restore-lk` |
| B. install | vivo 升级器接受包（全量、签名完整） | 目标槽写成新系统 | 升级失败：什么都没动，重来 |
| C. finish | `su -c id` 含 `uid=0`；`ksud boot-patch` rc=0；dd 后读回 == 期望哈希 | `init_boot_<slot>` 被替换 | 读回不一致 → 立刻 dd 回原厂（有原厂哈希） |
| D. gate | 三项全 PASS | `[GO]` | `[NO-GO]` + 具体修复命令 |

---

## 4. 与"拦截 reboot"的关系

不需要拦截 reboot（也拦不住）：

- OTA 是在**安装阶段**写 `lk_<target>` 的，不是重启瞬间；
- watcher 200ms 轮询，实测在 1 秒内把官方 LK 改回补丁版（记录：`10:47:22 restored: a920f5d2… -> 748a4e10…`）；
- 所以"重启"本身变得无害，只要 watcher 在安装期间活着。

---

## 5. 落成命令（`add-flash ota-*`）

```
add-flash ota-prepare    # 备份 misc + 校验 LK + 起 watcher（需要 root）
                          # 然后人去设置里点"本地升级"
add-flash ota-finish     # 重启后：要求 root（先跑 preload/late-load）
                          # 取 init_boot → ksud boot-patch → 写回 → gate
```

对应到本次实战的全部脚本：

| 步骤 | 脚本 |
|---|---|
| LK 守护 | `scripts/lk-watch.sh` |
| 临时提权 | `preload.so --full`（kit 内 payload） |
| KSU late-load | `scripts/late-load-ksu.sh` |
| 取 init_boot | `scripts/dump_ib.sh`（实战里的临时脚本，逻辑同 `dd`） |
| 打补丁 | `scripts/patch-init-boot.sh` |
| 写回 | `scripts/flash-init-boot.sh` |
| 闸门 | `add-flash gate` |

---

## 6. 与未解锁机的边界（不要混）

| 事项 | 解锁机 | 未解锁机 |
|---|---|---|
| 升级方式 | 官方 OTA / 本地升级 + 本 workflow | 通常不敢升级（一升级就丢解锁） |
| root 载体 | `init_boot`（A/B + GKI） | `boot`（旧机型） |
| 写权限 | 补丁 LK 常驻 | 只有跃迁窗口 |
| 工具 | `add-flash`（本仓） | Shark / Shizuku 等漏洞工具 |

> 本仓的 `add-flash` **不负责破解**：它假设设备已解锁（或已有 root），只做"写分区 + 判定"。
> 漏洞利用属于另一层，属于"取件"用的一次性工具。
