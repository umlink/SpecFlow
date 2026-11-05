# Web AI 编码约定

适用本仓。组合工作区同时遵循 [根约定](../AGENTS.md)；独立检出时使用任务提供的有效规格，缺失会影响业务的规则先核实。

- 修改入口、目录、路由、权限、组件、请求或前端测试前，必须读 [前端开发规范](docs/development.md) 的对应节。执行采用其中入口链和业务 feature 边界，按需创建文件。
- 修改 UI 前，必须读 [系统 UI 风格规范](docs/ui-design.md) 对应章节；删除配色、下拉/搜索/滚动、任务弹窗及任务列表/看板按其中已确认规则实现。
- 沿用 React 19/TS/Vite 8、React Router 7、shadcn/ui/Tailwind、TanStack Query 和 openapi-fetch；初始化先核对依赖兼容并写 lockfile，版本不能跟随最新网页自动升级。
- 页面仅组合展示和交互；业务请求在 feature api/query 文件，底层网络只在 `src/lib/api`，跨业务组件不能反向依赖具体 feature。
- 路由与菜单读取同份元信息；平台、全局账号、组织、项目分层校验；URL 与前端隐藏只用于导航体验，实际授权由后端决定。
- 每个租户/项目查询 key 带完整作用域；切换组织项目取消旧请求并隔离缓存，旧响应不能更新新页面。
- 401 按请求层认证流程处理；网络/5xx/409 保留登录与编辑内容；403 保留全局登录，按无权/组织停用态处理并清理受限缓存，不继续展示已撤权内容。写请求不盲目重试；409 不自动覆盖。
- 本地 UI 状态、URL 筛选、服务端缓存各自一个来源；表单使用 RHF + Zod，派生数据直接计算，Effect 仅用于外部同步且负责清理。
- 先复用 shadcn 基础组件，再做局部业务组件；出现真实跨页面复用再抽公共组件，不搭万能表格/表单配置引擎。
- 前端只读取受保护的内部附件引用，不持有七牛或模型密钥；Markdown 用统一安全渲染；生成 API 类型通过命令更新。
- 变更按 [简单 SDD](../.project-flow/development.md) 对应已有 REQ/AC，验证实际 lint/typecheck/build 及受影响交互；缺 scripts/依赖时先落实工程或说明限制，不冒充通过。

当前前端已实现范围、页面入口、验证边界和剩余项见[Web README](README.md)、[交付状态](../.project-flow/changes/delivery-status-sync.md)与[进度](../.project-flow/progress.json)。继续页面开发或判断缺口前核对这些入口及对应 changes；任务列表与正式四列看板均已接入虚拟滚动，看板各列独立分页及有限页缓存，见[看板交付](../.project-flow/changes/task-board.md)。开发专用原型不作正式验收；历史概览微调未追加验证的边界仍保留，本轮看板按自身证据核对。
