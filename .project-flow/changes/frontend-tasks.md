# 前端任务列表与任务详情

## 目标与边界

实现项目工作区"任务"页签：任务列表（筛选、虚拟滚动、创建）与任务详情（B-05 状态流转、阻塞原因、关联需求展示、属性编辑、评论、附件）。不覆盖看板视图、AI 拆解与工时录入；关联 REQ-004 / AC-009、AC-010、AC-011，行为规则遵循 B-05 任务状态表与 B-01 权限。

## 行为与验收

- 列表：按状态/优先级/迭代（含未排入）/负责人筛选与业务编码精确查询，条件写入 URL；行点击进入详情；近底部滚动加载下一页（TanStack Virtual）。
- 创建：标题必填；关联需求时不提交 iterationId，由服务端取需求当前迭代；估算工时校验为大于 0 的数字；截止日期为租户日历日期。
- 详情状态机（展示层收敛，服务端为最终校验）：
  - 待办/进行中/阻塞 执行态互转；转入阻塞必须填写阻塞原因（客户端禁用空提交 + 服务端校验），离开阻塞后原因保留为历史并在页面展示当前原因。
  - 执行态可标记完成（done）、二次确认取消（cancelled）；已完成/已取消仅可显式重开到待办，确认对话框提示"关联需求仍属已完成迭代时会失败"。
  - 有需求任务的迭代选择器禁用并提示"跟随需求当前迭代"（TASK_ITERATION_MISMATCH 1302 兜底文案）；无需求任务可改排开放迭代。
- 估算工时与截止日期按"保存工时与截止"提交，版本号乐观锁；优先级/负责人即时 PATCH。
- 删除：hasCloseSnapshot 时禁用并说明"已进入关闭快照的任务不能删除，请改用取消"。
- 评论与附件复用 work-items 共用卡片（documentType='task'）。

关键失败路径：乐观锁 409 VERSION_CONFLICT 提示刷新；关闭结转例外 409 STATE_CONFLICT 提示先重开需求对齐归属；403/404 呈现无权与加载失败态。

## 契约与数据影响

无契约变更。前端新增 `features/tasks`（schemas/api/queries/页面）与 `features/work-items`（评论/附件共用组件，自 requirements 抽出）；`requirements` 相应收敛（评论/附件 API 与 schema 迁移至 work-items，删除 requirement-comments/requirement-attachments 组件）。路由启用 `/projects/:projectId/tasks` 与 `/tasks/:taskId`；E2E 夹具有状态化任务（状态/标题/阻塞原因/历史）。

## 最小任务

- work-items 共用组件与 requirements 重构（本切片）
- tasks schemas/api/queries、列表页、创建对话框、详情页
- navigation/router 启用 tasks
- 单元测试（api 5、列表 3、详情 4）与 E2E（5 场景）
- 文档更新（本文件、AGENTS.md 范围）

## 验证结果

- `pnpm typecheck` / `pnpm lint` / `pnpm build`：通过。
- `pnpm test`：54/54（13 个文件）通过，含任务域 12 项新用例与需求域回归。
- `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`：19/19 通过（新增 tasks.spec.ts 5 场景；bootstrap 工作台详情文案保持兼容）。
- 截图复查 1280px 任务列表与详情：列对齐、属性与时间线渲染正常，无横向溢出。
- 未执行：真实联调（后端接口以 Mock 契约仿真）、逾期筛选 dueFrom/dueTo（列表未暴露该筛选，逾期呈现依赖工作台）。

## 2026-10-31 正式看板补齐

此前看板缺口由 [正式任务看板](task-board.md) 覆盖：四列、各列分页/有限缓存/虚拟化、拖动及菜单、可编辑详情弹窗/全屏、失败/版本/未知结果与归档处理均已接入。原切片和历史验证数字保留，本轮实际结果以新记录为准。
