# FE-06 迭代列表与迭代详情

## 目标与边界

实现项目工作区"迭代"页签：迭代列表（状态/编码筛选、分页、创建）与迭代详情（B-05 状态动作、计划字段编辑、统计卡、任务数燃尽、关闭历史与快照、附件）。关联 REQ-014 / AC-101、AC-049、AC-050、AC-051、AC-052、AC-053、AC-079、AC-081、AC-082、AC-105，行为规则遵循 B-05 迭代状态表与 B-01/B-04 权限。不覆盖需求/任务在迭代内的增删改（仍在各自页面）、AI 周报与风险；迭代不提供评论（后端评论 documentType 仅 requirement/task）。

## 行为与验收

- 列表：按状态（计划中/进行中/已完成）筛选与业务编码精确查询，条件写入 URL；行点击进入详情；offset 分页近底部滚动加载。
- 创建：名称与计划起止日期必填，计划结束不早于开始；目标为可选 Markdown；创建后进入详情。权限 UI 不预判，403 呈现无权提示。
- 详情状态机（展示层收敛，服务端为最终校验，见 B-05 迭代表）：
  - 计划中：可开始（服务端拒绝同项目已有进行中迭代时提示）、可删除（未开始且无需求/任务；有内容时禁用并说明先移出）。
  - 进行中：可完成；完成前拉取 close-preview，确认框展示需求完成/取消/剩余与任务完成/取消/剩余，说明"未完成需求及全部执行态任务将移出至无迭代（含无需求任务），已完成/已取消需求与终态任务保留"，确认携带 summaryHash + confirmCarryOver。
  - 已完成：可重开（同项目无另一进行中时服务端放行）；详情统计只读，计划字段不可编辑。
  - 禁止路径：计划中直接完成、进行中退回计划、已完成退回计划——不提供入口。
- 计划字段（名称/目标 Markdown/起止日期）按版本号乐观锁保存；已完成迭代编辑入口禁用。
- 统计卡：需求完成数/完成率（取消分列、分母 0 显示不适用）、任务完成/取消/剩余、未估算数、预估工时、"日期范围内任务累计工时"独立卡并标"按日期累计，非独占，不可跨执行段/迭代相加"及统计截止时刻；无执行区段时工时卡显示不适用。
- 燃尽：Recharts 3 折线图，实际剩余与理想线并绘；historyInsufficient 时说明缺历史，plannedOverdue 时标注计划已逾期；单位仅任务数。
- 关闭历史：列出各执行段统计；点击查看只读快照（任务/需求清单、状态、估算与实际），补记工时不回写快照说明。
- 附件复用 work-items 附件卡（documentType='iteration'）；attachment 文档类型枚举扩展 'iteration'，评论枚举保持 requirement/task。

关键失败路径：乐观锁 409 VERSION_CONFLICT 提示刷新；开始时 409（同项目已有进行中迭代，ITERATION_ALREADY_ACTIVE/STATE_CONFLICT）提示先完成当前迭代；关闭 409 STATE_CONFLICT 提示数据已变化后重试；403/404 呈现无权与加载失败态。

## 契约与数据影响

无契约变更。前端新增 `features/iterations`（schemas/api/queries/页面/燃尽图/关闭历史），需求域的 `iterationOptionSchema`、`listProjectIterations`、`projectIterationsQuery` 迁移至迭代域并更新引用（requirements/tasks 不再自持迭代列表查询）；`MarkdownPreview` 从 requirements 移至 `components/business` 供迭代目标复用；work-items 附件 documentType 扩展 `'iteration'`。路由启用 `/projects/:projectId/iterations` 与 `/iterations/:iterationId`；`projectTabs` 启用迭代页签；新增依赖 recharts 3（技术基线既定图表库）。E2E 夹具补充迭代详情/状态动作/关闭预览/燃尽路由。

## 最小任务

- iterations schemas/api/queries（含 requirements 迭代查询迁移）
- 迭代列表页、创建对话框
- 迭代详情页：状态动作与关闭确认、字段编辑、统计卡、燃尽图、关闭历史与快照、附件
- MarkdownPreview 迁移、work-items 附件类型扩展、路由与页签启用、recharts 依赖
- 单元测试（api、列表、详情）与 E2E（迭代主流程）
- 文档更新（本文件、AGENTS.md 范围）

## 验证结果

- `pnpm typecheck` / `pnpm lint` / `pnpm build`：通过。
- `pnpm test`：76/76（17 个文件）通过，含迭代域 15 项新用例与需求/任务域回归。
- E2E：`e2e/iterations.spec.ts`（3 场景：列表/详情统计与燃尽、关闭确认与快照、计划态禁删与开始）与夹具路由已写好，因本轮时序未执行，下次开工先跑 `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`；截图复查与真实联调均未执行（后端接口以 Mock 契约仿真）。


