# FE-07 项目「风险」页（规则风险）

## 目标与边界

启用项目工作区的「风险」页签，展示服务端按组织阈值实时计算的确定性规则风险。关联 REQ-007 / AC-019、AC-020、AC-034、AC-073、AC-080、AC-083、AC-085、AC-093、AC-097；规则与阈值口径遵循 B-05～B-07，权限沿用项目访问校验。

本轮只做**规则风险**：不实现 AC-021 的 AI 处置建议（AI 前端整体尚未接入，风险建议接口 `POST /ai/risk-advice-requests` 已有后端）。页面只用一行说明告知「AI 处置建议需组织管理员在设置中启用模型后才可用」，不提供点了无效的按钮。也不新增风险处置状态机、人工关闭风险、风险导出或组织「风险规则」设置页（阈值读取响应自带的 `thresholds`）。

## 行为与验收

- 页签：`projectTabs` 中 `risks` 由 `path: null`（禁用占位）改为 `risks`，导航成为真实链接；路由 `/organizations/:tenantId/projects/:projectId/risks` 懒加载启用。
- 元信息：显示数据截至时间（按租户时区格式化）、时区、总项数与「刷新风险」；每次进入或刷新都重新请求，服务端按最新数据重算。
- 阈值说明：直接展示本次响应中的 `thresholds`——成员过载（未完成任务数或预估工时）、临近截止（剩余天数与完成率）、工时超支倍数，供读者核对命中口径，不在前端硬编码默认值。
- 分组：按固定顺序逾期 → 阻塞 → 过载 → 需求无任务 → 临近截止 → 工时超支分组，组标题为类型徽标 + 服务端 `counts` 计数；空组不渲染。
- 行内容（AC-019、AC-020）：
  - 逾期：标题、已逾期天数（按租户时区的数据截至日计算）、负责人、截止日期。
  - 阻塞：标题、阻塞原因、负责人、截止日期。
  - 过载：成员名、未完成任务数、预估工时、未估算任务数。
  - 需求无任务：需求标题、说明文案。
  - 临近截止：项目名、说明文案。
  - 工时超支：标题、预估/实际/偏差工时。
- 跳转：`subject.type` 为 task 跳任务详情、requirement 跳需求详情、project 跳项目概览；成员（`user`）无对应页面，渲染为纯文本，不生成死链。
- 筛选：类型下拉（含各类计数）写入 URL `?type=`，刷新与分享后保持；切换即按 `type` 重新请求。
- 分页：服务端游标分页，`pageInfo.hasMore` 为真时显示「加载更多风险」，页脚显示「共 N 项 · 已加载 M 项」。
- 状态：加载骨架、`ProjectError`（403/404 呈现无权限态并带请求编号）、空态区分「全部未命中」与「该类别无命中」。
- 缓存：查询键置于项目作用域 `['tenant', tid, 'project', pid, 'risks', filters]` 下，任务、需求、迭代的写入失效函数补一条 risks 失效，工时写入原有项目级失效已覆盖。

## 契约与数据影响

无契约变更，直接使用既有 `GET /api/tenants/{tenantId}/projects/{projectId}/risks`（`listProjectRisks`）。前端新增 `features/risks`（schemas/api/queries/页面/徽标/测试）；`features/projects/schemas.ts` 的 `riskTypeSchema`、`riskItemSchema` 改为导出（仅可见性变化，`RiskType` 类型改为引用 `riskTypeSchema`，dashboard schema 行为不变）供风险域复用；`lib/paths.ts` 增加 `requirement`、`task` 两个路径构造函数；`app/navigation.ts` 启用 risks 页签；`app/router.tsx` 增加 risks 路由。

## 最小任务

- projects schema 导出风险条目 schema（本切片）
- risks schemas/api/queries、风险徽标、列表页
- navigation/router/paths 启用
- 任务、需求、迭代写入失效补 risks
- 单元测试 5 项（分组与阈值、URL 筛选、跳任务详情、跳需求详情、空态）
- 文档更新（本文件、AGENTS.md 范围）

## 验证结果

- `pnpm typecheck`：通过。
- `eslint src/features/risks src/app src/lib/paths.ts` 等改动范围：通过（0 error / 0 warning）。
- `prettier --check` 改动文件：通过。
- 单元测试：`vitest run src/features/risks` 5/5 通过；回归 `projects` 10、`tasks` 12、`iterations` 15、`requirements` 10、`workbench` 10、`lib` 19 全部通过。
- `pnpm build`：通过，产出独立 chunk `risk-list-page-*.js`。
- 真实联调（浏览器，非 mock）：以演示账号登录真实后端与远程 MySQL，打开 DEMO 项目风险页，读到 `total 4`（逾期 2、阻塞 1、成员过载 1，阈值 5 项/40h、7 天/80%、1.2 倍）；类型筛选写入 `?type=overdue` 后列表收敛为 2 项；点击逾期行的任务链接进入对应任务详情页。页签由禁用占位变为可点击链接。
- 未执行：`pnpm test` 全量单次运行在当前环境因 vitest worker 超时/进程被杀失败（与本次改动无关，按目录分批运行均通过）；`pnpm lint` 全量运行触发宿主 `EPIPE`，改为按改动目录运行；未新增 Playwright E2E mock 用例（浏览器验收已用真实后端完成）；AC-021 AI 建议、组织「风险规则」设置页与其他组织设置页不在本轮。

## 已知遗留

- 任务详情页存在 React 重复 key 警告（`{startDate,endDate}` 一周区间重复渲染），为既有问题，不在本次改动范围。
