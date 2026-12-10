# 0.5 计划（已按 ADD 范式重写）

正文已迁到 ADD 规范位置，本文件仅作指针，避免两份真源：

- **Plan**：`.add/plans/…/add-flash-升级玩法通用化-plan-v1.md`（ADD 脚手架，本地生成、**不入库**）
- **Spec / Tasks / Checklist**：`.add/specs/add-flash-升级玩法通用化/`（Step 1 生成，本地**不入库**）
- **证据链**：`docs/RECORD-19.11-to-29.10-升级实录.md`、`docs/WORKFLOW-解锁机的定制升级.md`、`docs/PRINCIPLE-升级保root的底层原理.md`

重写要点：按 `standard-plan-template.md` 补齐 PLAN 元信息（含 ADD-7 审计策略）、HITL 计划总览、Review 回流表、方案选型、文件级数据流与回退链、Plan→Spec 映射、轮次化 Task 概要、验收标准；原先写在 Plan 里的不变量细节与判定表，下沉到 Spec 的 WHEN-THEN 条款。
