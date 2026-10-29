# Web AI 编码约定

适用本仓。组合工作区同时遵循 [根约定](../AGENTS.md)；独立检出时使用任务提供的有效规格，缺失会影响业务的规则先核实。

- 修改入口、目录、路由、权限、组件、请求或前端测试前，必须读 [前端开发规范](docs/development.md) 的对应节。执行采用其中入口链和业务 feature 边界，按需创建文件。
- 沿用 React 19/TS/Vite 8、React Router 7、shadcn/ui/Tailwind、TanStack Query 和 openapi-fetch；初始化先核对依赖兼容并写 lockfile，版本不能跟随最新网页自动升级。
- 页面仅组合展示和交互；业务请求在 feature api/query 文件，底层网络只在 `src/lib/api`，跨业务组件不能反向依赖具体 feature。
- 路由与菜单读取同份元信息；平台、全局账号、组织、项目分层校验；URL 与前端隐藏只用于导航体验，实际授权由后端决定。
- 每个租户/项目查询 key 带完整作用域；切换组织项目取消旧请求并隔离缓存，旧响应不能更新新页面。
- 401 按请求层认证流程处理；网络/5xx/409 保留登录与编辑内容；403 保留全局登录，按无权/组织停用态处理并清理受限缓存，不继续展示已撤权内容。写请求不盲目重试；409 不自动覆盖。
- 本地 UI 状态、URL 筛选、服务端缓存各自一个来源；表单使用 RHF + Zod，派生数据直接计算，Effect 仅用于外部同步且负责清理。
- 先复用 shadcn 基础组件，再做局部业务组件；出现真实跨页面复用再抽公共组件，不搭万能表格/表单配置引擎。
- 前端只读取受保护的内部附件引用，不持有七牛或模型密钥；Markdown 用统一安全渲染；生成 API 类型通过命令更新。
- 变更按 [简单 SDD](../.project-flow/development.md) 对应已有 REQ/AC，验证实际 lint/typecheck/build 及受影响交互；缺 scripts/依赖时先落实工程或说明限制，不冒充通过。

已实现登录、组织选择、个人工作台、只读事项详情，以及项目列表（新建/归档筛选/分页）、项目概览（统计、状态分布、成员负载、工时、风险摘要、最近更新）、项目设置（基本信息、成员管理、归档/恢复）、需求列表（筛选/未规划与按迭代/虚拟滚动）、需求详情（Markdown 描述、状态操作、迭代移动、评论、附件）、任务列表（筛选/虚拟滚动/创建）、任务详情（B-05 状态流转、阻塞原因、关联需求、评论、附件）与迭代列表（筛选/编码查询/分页/创建）、迭代详情（B-05 开始/关闭/重开/删除、计划字段编辑、统计卡、任务数燃尽 Recharts、关闭历史与快照、附件）；评论与附件卡片抽为 work-items 共用组件，迭代列表查询由 iterations 域提供。认证、请求协调、API类型生成和验证命令以实际源码/package.json为准。证据与后置页面见[登录与工作台切片](../.project-flow/changes/frontend-login-workbench.md)、[项目域切片](../.project-flow/changes/frontend-projects.md)、[项目设置切片](../.project-flow/changes/frontend-project-settings.md)、[需求域切片](../.project-flow/changes/frontend-requirements.md)、[任务域切片](../.project-flow/changes/frontend-tasks.md)和[迭代域切片](../.project-flow/changes/frontend-iterations.md)。已实现任务详情工时录入、个人工时周视图及项目工时汇总，见[工时切片](../.project-flow/changes/frontend-timesheets.md)；风险、周报、通知与组织设置页面仍待开发；其他业务feature按实际用例继续，已通过切片不代表全部前端完成。
