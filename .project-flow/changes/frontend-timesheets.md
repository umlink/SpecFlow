# FE-07 工时录入、个人周视图与项目工时报表

当前状态提示（2026-10-30）：本页保留初版和后续重排的分轮结果；CSV 入口已在 [审计导出](frontend-audit-exports.md) 落地，工时参数已在 [组织设置](frontend-tenant-settings.md) 实现。初版“延期 E2E”不覆盖后续七日概览/记录重排的针对性检查；最终微调未追加验证，真实剩余项见 [交付状态](delivery-status-sync.md)。

## 目标与边界

关联 REQ-017 / AC-067～073、075、078、079、084、094、095 及 B-01/B-05/B-06/B-09/B-10。沿用现有 shadcn、请求层、RHF/Zod 和 Query 作用域；实现任务详情逐条录入、我的工时周网格及项目工时统计。不增加计时器、审批、复制上周或通用报表框架。

## 行为与验收

- 工作日期使用租户今天与时区，读取当前步长、日上限和编辑窗口；服务端仍负责跨项目日合计、授权和归档的最终校验。
- 新增/编辑/删除针对独立条目，网格点击展开当日条目，不覆盖聚合数字。关闭弹窗、路由离开与刷新保护未保存内容；409 保留输入；网络结果不明保留同一请求标识，禁止编辑后盲目重发。
- 普通成员只看本人明细和项目/任务整体汇总；管理能力由服务端当前项目作用域返回，成员筛选仅向有权限者提供。
- 区间投入与整个任务累计偏差分别展示，取消、无估算、非任务工时分列，投入参考比例说明分母。

## 契约与数据影响

增加只读 `GET /api/tenants/{tenantId}/my-time/policy?projectId=`，向正常成员返回最小工时规则及指定项目实时管理/归档能力，不开放组织设置。列表增加互斥的 nonTask 筛选，周视图行补充受同一授权过滤保护的项目名、任务标题/编码，避免页面逐行查询。Controller/Zod 导出 OpenAPI 并生成前端类型，无迁移或依赖升级。

## 最小任务

最小只读策略/筛选/行标签 → 契约导出 → timesheets schemas/api/queries → 共享条目表单与列表 → 周视图/项目汇总/任务入口 → 单元组件检查及文档同步。

## 验证结果

- Web：`pnpm typecheck`、`lint`、`build`、`api:check` 通过；`pnpm test` 87/87，通过关键表单步长、版本冲突、网络未知结果同键重试、离开保留输入、权限筛选、归档只读与周网格场景。本次工时测试 11 项。
- Server：`pnpm typecheck`、`lint`、`format:check`、`test`（45/45）、`openapi:export`（包含构建）通过；真实 Fastify/MySQL 工时集成测试 15/15，新增普通成员策略授权/撤权及非任务筛选、周行标签验证。
- 契约由 Controller/Zod 导出，两端快照一致，生成类型校验通过，当前 103 paths / 129 operations。
- 工时集成测试首次发现拉取后的测试库缺少 `tasks.code`。仅向专用 `krflow_test` 应用了仓库已有 `20261029000200_business_codes` 迁移后重跑通过；未重置数据、未改开发库，本次未新增迁移。
- Node 22.22.3 下按现有 frozen lock 安装缺失依赖；未升级依赖。Table 由现有 shadcn CLI 添加，无新增包。
- 本次修改文件的格式检查通过；Web 全量 `format:check` 报告 8 个拉取时已有、未修改文件的格式问题：`e2e/support/api-fixture.ts`、`src/features/iterations/{api.ts,iteration-detail-page.test.tsx,iteration-detail-page.tsx,iteration-list-page.tsx,queries.ts}`、`src/features/projects/project-overview-page.tsx`、`src/features/requirements/queries.ts`。未扩展格式修正范围。
- 按用户本轮指令不补跑 E2E，未完成浏览器三档视口视觉核对及真实前后端页面联调；单元/组件和真实数据库测试分别记录，不代替浏览器验收。CSV 导出、独立工时设置页面后续开发。

根共享文档同步：`api-contracts.md`、`progress.json`、`backend-plan.md`、根 `AGENTS.md`/`README.md`；应用说明同步 Web AGENTS/README。

## 缺陷修复（2026-10-29）

- 症状：进入任务详情页，控制台报 React「Encountered two children with the same key」，重复键值为当前区间对象（如 `{"startDate":"2026-10-23","endDate":"2026-10-29"}`）。
- 原因：`features/timesheets/task-time-card.tsx` 中 `TimeRangeFilter` 与 `TimeEntriesPanel` 是同一父节点的兄弟，两者都用 `key={JSON.stringify(range)}`，键值完全相同；React 要求兄弟节点 key 唯一。
- 修复：保留「区间变化即重新挂载、重置筛选与明细内部状态」的原意，给两个 key 加互不冲突的前缀 `filter:` 与 `entries:`。项目工时页的 `TimeRangeFilter` 与 `Select` 为兄弟但前者是唯一带 key 的非列表节点，不构成重复，未改动。
- 验证：真实后端与浏览器打开任务详情，重复 key 警告消失（修复前同路径必现 1 条）；工时明细卡正常渲染区间、空态、分页。`pnpm typecheck`、该文件 ESLint、Prettier 检查通过，任务域单测 12/12 通过，`pnpm build` 通过。
- 未新增单元测试：`features/timesheets` 目前没有组件测试基线，为该单行修复单独搭建查询/面板夹具不划算；以真实浏览器复现与复查作为证据。

## 我的工时页面重排（2026-10-30）

- 关联 REQ-017 / AC-069、071、084；用户要求重新设计原有工时页，并指定每日投入的配色与分隔。保持白底、中性色组件、原有统计口径和录入规则；无后端、契约、依赖或数据迁移变更。
- 页头提供明确的“记录工时”主操作，选择项目后复用原工时表单。周切换集中到同一区域；三个摘要改为轻量指标带，下面用七日柱形概览展示实际投入。摘要与每日投入之间增加细分割线，星期文字加粗；单日达到 8h 用 emerald-500，不足 8h 的正数用 amber-400，0h/未到日期保留中性基线。8h 只控制本页颜色，不改变日上限、编辑窗口或统计口径。按用户截图移除底部重复统计说明。
- 默认工作记录按当前分页的项目归组，显示任务名称、编码、已录日期及累计；日期打开当天独立条目，“明细”打开该项工作的选中整周。可切换周表维护原七日网格。每页仍为 20 项，顶部每日/周总计仍包含全部分页，不把本页项目行当作全量项目统计。
- 明细始终指定当前用户；归档只读、未来日期禁写、步长、未保存离开保护、409 保留输入、网络未知结果同键重试复用原流程。加载中与失败不显示为未记录，跨年周完整展示结束年份。
- 实现：`my-time-page.tsx`、新增 `my-time-week-view.tsx`；`TimeEntryDialog` 增加可选默认打开/隐藏内部触发器/关闭回调，原调用默认行为不变。
- 验证：工时相关组件/日期测试 10/10；Mock 浏览器测试 2/2，覆盖三档桌面视口、按日/整周明细、未来日期禁写、周切换空态、项目选择及保存。真实开发页面只读打开并截图，未对共享开发库执行写入。类型构建、局部 ESLint、契约生成校验通过；首次构建发现新测试混用了 Playwright 的 `exact` 参数，改用 RTL 正则名称匹配后构建通过。最终颜色微调另做格式/静态与浏览器视觉核对，非新增业务验收。
- 设计与证据：`docs/prototype/web/design/06-my-time-redesign-v1.md`；用户视觉反馈继续在原页迭代。此记录不替代原历史全量测试，也不声明真实持久化写流程已重验。
