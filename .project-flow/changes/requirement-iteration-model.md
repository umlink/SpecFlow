# 需求与迭代归属模型调整

## 目标与边界

用户授权按“项目 → 迭代 → 需求 → 任务”调整归属：一个项目有多个迭代，迭代内包含需求；需求可拆分为任务，也可创建不挂需求、直接选迭代的任务；需求与迭代保留各自生命周期。关联 REQ-003/004/014、AC-104/105，替换此前“迭代只收任务、需求不绑迭代”的排期方式。

本轮仅修改当前规格、设计、架构、API、数据模型和状态审查文档；未生成 Prisma schema、迁移、接口或页面代码，未运行数据库、浏览器或联调验收。

## 行为规则

- 需求增加可空当前迭代。草案/已确认可未规划；进入实现中前必须排入同项目计划中/进行中迭代；一个需求最多一个当前迭代。
- 需求排入、移出、换迭代是显式动作并审计。未完成任务同事务跟随，已完成/已取消任务保留原迭代作为历史；写需求与任务范围事件。已完成/已取消需求不能直接移动，须先重开。
- 有需求的任务，执行态迭代必须等于需求当前迭代，不能单独换迭代；需求未排期时任务同样未排期。无需求任务可直接选迭代。需求当前迭代已完成时不能新建任务，须先重开需求，再按排期规则移入开放迭代。
- 迭代关闭先固定快照，再移出未完成需求及其未完成任务、以及已完成/已取消需求下仍未完成的任务；完成/取消需求与终态任务保留关联。需求状态不自动改变。实现中需求可因关闭迭代暂时未排期，显示待重新排期。
- 从已完成迭代重开需求先清空当前迭代，且只能重开为草案/已确认；进入实现中须先重新排期。旧快照不变；需求完成或取消但仍有未完成任务时，关闭迭代会移出任务，继续执行须先重开需求并重新排期。
- 燃尽仍只按任务数；需求完成数/完成率单独统计，完成率=done/(关联需求数-cancelled)，取消分列，分母0显示不适用。
- 进入过关闭快照的需求增加 `has_close_snapshot` 保护，禁止物理删除，使用取消；该保护不随重开或移出迭代清除。
- SRC-012 的“待规划 Backlog”排除保持：不新增独立 Backlog 页面、排序或批量规划，仅保留需求列表的“未规划”筛选。

## 文档影响

| 文档 | 变更 |
| --- | --- |
| [spec](../spec.md) | r14；SRC-025；REQ-003/004/014、AC-006/009/049/050/051/052、新增 AC-104/105、B-05、删除规则、修订表 |
| [design](../design.md) | r6；需求列表/详情的所属迭代与排期、任务新建关系、迭代需求页签与关闭结转、r12 交互说明 |
| [architecture](../architecture.md) | r6；锁顺序、迭代关闭事务、范围事件、需求移动、REQ-003/004/014 必验项 |
| [api-contracts](../api-contracts.md) | r5；需求迭代字段/筛选、move-iteration、任务迭代派生与错误码、迭代关闭口径 |
| [data-model](../data-model.md) | r6；requirements.iteration_id、范围事件 object_type、快照需求计数、DM-11 |
| [state-review](../state-review.md) | r12；不变量与 ST-39～48 |
| [backend-tooling](../backend-tooling.md) | r5；范围事件与锁顺序同步 |
| [scope-candidates](../scope-candidates.md) | 基线 r14，补充未规划与 Backlog 的边界 |
| [ai-prompts](../ai-prompts.md) | 拆解任务继承需求迭代，不改变需求排期 |
| [tech-selection](../tech-selection.md) | r5；基线引用同步到 data-model r6/architecture r6/API r5 |
| [qiniu-integration](../qiniu-integration.md) | 基线引用同步到 spec r14/design r6 |

历史版本保存为 `history/spec-r13.md`、`history/design-r5.md`、`history/architecture-r5.md`、`history/api-contracts-r4.md`、`history/data-model-r5.md`、`history/state-review-r11.md`、`history/backend-tooling-r4.md`。

## 验证结果

- 检查记录：[验证 JSON](../evidence/requirement-iteration-model-validation.json)。
- 文档交叉检查：当前基线文档（spec/design/architecture/API/data-model/backend-tooling/tech-selection）不再引用旧版 spec r13/design r5/data-model r5/architecture r5/API r4 作为基线；评审记录、历史文件与既有变更记录保留原版本。
- 一致性检查：需求迭代字段在 spec、数据模型、API、设计、状态审查中均有对应规则；AC-104/105 已在 REQ-003/004/014 与设计页面映射。
- 未运行：Prisma/MySQL 迁移、接口、前端页面、并发事务、浏览器与联调。数据模型仍为逻辑表结构，迁移和真实并发验证留待实现阶段。
