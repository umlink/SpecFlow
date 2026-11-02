# 通用表格与需求列表试点

后续接入：2026-11-02 用户追问任务列表后，同一通用组件已扩展用于任务列表；相关行高、状态/优先级编辑和验证见 [任务列表增量](task-list-inline-edit.md)。下文保持原需求试点交付范围。

## 目标与边界

按用户 2026-11-02 授权，采用技术基线中的 TanStack Table 8 与现有 shadcn/主题封装通用展示组件，先替换需求列表供体验评审。关联 REQ-003、AC-006/023/066/104；复用 B-01/05/09/10，不修改状态、权限或写入流程。

用户本次明确要求通用组件，作为前端规范“先有两个复用上下文”的局部例外；仅提取列渲染、尺寸/显隐、虚拟滚动、加载反馈，不增加业务配置引擎。

## 行为与验收

- 紧凑表格、固定表头和首列；鼠标/触屏调整列宽、键盘左右调整与 Home/双击复位；可隐藏非必要列并恢复默认。
- 列宽和显隐只在当前浏览器保存，校验读入数据；存储不可用时仍可操作并提示仅本次生效。
- 保留现有服务端筛选、Excel、逐页加载、总数、标题打开详情与返回路径。筛选/项目变化重置滚动，不持久化业务数据。
- 不提供接口未支持的排序，不对已加载分页作局部排序。保留空、错误、403反馈；后续页网络/5xx/429 失败保留已加载行并允许重试，401/403/404 等拒绝仍移除受限内容。

## 契约与数据影响

无 API/后端/数据库变更。新增精确锁定的 `@tanstack/react-table` 8.x，继续复用 TanStack Virtual 3。业务列、请求、路由保留在 requirements feature。

## 最小任务

1. 通用组件及浏览器列偏好校验。
2. 需求业务列与现有列表接入。
3. 列偏好/键盘/分页失败等定向验证、现有交互回归及三档桌面浏览器核对。

## 验证结果

2026-11-02 本地验证完成：

- `pnpm test -- src/components/common/data-table.test.tsx src/features/requirements/requirement-list-page.test.tsx`：2 文件 11 项通过，覆盖列宽键盘/边界/恢复、无效偏好、必要列、存储受阻、筛选重置、追加页失败重试与追加页 403 撤权清屏。
- Chrome Mock API：`pnpm test:e2e e2e/requirement-table.spec.ts e2e/requirements.spec.ts --workers=1 --output=../.project-flow/evidence/requirement-table-browser/final-test-results`（`PLAYWRIGHT_CHANNEL=chrome`），最终独立一轮 9/9 通过。包含 1440×900、1280×720、1024×768；固定表头/首列、44px 行高、页面无横向溢出、鼠标/键盘列宽、显隐/刷新/恢复、分页虚拟渲染、筛选与详情/评论/完成确认。
- 当前源码及本轮新增 E2E/Vite 配置的 ESLint、受影响代码 Prettier、`pnpm typecheck`、`pnpm build` 与 `git diff --check` 通过。全目录 `pnpm lint` 初轮被历史/测试产物拖慢后中断，不写为脚本全目录通过；README 原有格式提示不做无关整改。构建保留已有 Markdown/Mermaid 等大 chunk 提示。
- 既有完成确认 E2E 的旧文案断言改为当前具名对话框；`HEAD` 已存在“请核对关联任务与验收标准”，未改详情业务行为。此前 8/9 的历史轮次保留，最终 9/9 不与历史累加。
- 首轮测试输出曾在 Vite 根下触发追踪 HTML 热刷新；本轮自建输出已安全移至系统 Temp，最终追踪统一置于前端根外。三档截图位于 `evidence/requirement-table-browser/requirements-*.png`，机器摘要见 [验证记录](../evidence/requirement-table-validation.json)。

本轮浏览器数据为契约 Mock；本地 3000 API 不可用，未执行真实 API 数据联调、触屏设备或生产容量验收。千/万总数合成数据仅验证逐页加载和已加载集合的有限 DOM，不代表下载或验收全部万条。未提交、推送、部署；其他页面尚未迁移。

## 复用方式与交付文件

- `web/src/components/common/data-table.tsx` 接收 `columns: ColumnDef<T>[]`、`data: T[]`、稳定 `getRowId`、`label`。首版使用单层列，列应指定稳定 `id`；必需列设 `enableHiding: false`。首列可固定，`growColumnId` 指定吸收剩余空间的列。
- `resetKey` 表达查询作用域/筛选变化并重置滚动；`storageKey` 应保持稳定，需要切换偏好命名空间时由 React `key` 重建组件。保存内容只有列 ID、宽度与显隐，不含业务行或凭据。
- `totalCount/hasMore/isLoadingMore/loadMoreError/onLoadMore` 对接外部游标查询；表格不取数，也不截取/排序外部分页。命名滚动区可键盘操作，加载更多提供显式按钮。页面负责加载/空/错误/授权反馈，通用组件负责已加载行和追加页反馈。
- `requirement-table-columns.tsx` 保存七个业务列、状态/优先级展示、迭代名和标题打开详情；仅需求列表迁移。
- 包版本精确为 `@tanstack/react-table@8.21.3`，lockfile 通过 pnpm 重新生成；Vite 预构建名单补上新依赖。
- 共享文件：本说明、`design.md`、`changes/delivery-status-sync.md`、`progress.json` 与 `evidence/requirement-table-validation.json`。未修改产品状态规则、API、后端和迁移。
