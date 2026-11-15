# AIFlow Web

React 19 / TypeScript / Vite 8 / React Router 7，沿用 shadcn Base UI / neutral 主题。包含工作台、项目、需求与验收标准、任务列表/看板、迭代、测试与缺陷、工时、风险/周报、组织/平台管理、需求资料和 AI 助手等业务页面。项目由根 Git 仓库统一管理，开发遵循 [根约定](../AGENTS.md) 与 [前端约定](AGENTS.md)。

## 工程配置入口

- 类型与构建：[浏览器 tsconfig](tsconfig.app.json)、[工具与 E2E tsconfig](tsconfig.node.json)、[Vite 配置](vite.config.ts)；约定见 [开发规范](docs/development.md)。
- 组件与样式：[components.json](components.json) 管 shadcn 来源与别名，[globals.css](src/styles/globals.css) 管 Tailwind v4 CSS-first 主题；Base UI API 核对方式见 [前端约定](AGENTS.md#修改约定)。
- 请求与校验：[统一 client](src/lib/api/client.ts)、[Zod 错误字段区别](../server/docs/development.md#zod-4-错误字段)；代理与请求预算见 [部署说明](../deploy/README.md#配置与启动)。

## 启动

Node/pnpm 版本以本应用 `.nvmrc`、`package.json` 为准。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

访问 http://127.0.0.1:5173；开发代理默认将 `/api` 转发至 http://127.0.0.1:3000，后端需另行启动，`APP_ORIGIN` 应与前端访问地址一致。隔离联调可仅在Vite进程设置 `API_PROXY_TARGET`，此值不作为浏览器构建变量。

- `/login`：账号登录、字段错误、密码显隐及恢复说明。
- `/organizations`：组织选择、未加入/不可用状态。
- `/organizations/:tenantId/workbench`：四类任务摘要、全部未完成任务游标分页、我的需求、最近动态和只读详情。
- `/register`、`/invitations/accept`、`/password-reset`：注册、接受邀请和账号恢复落地；自助改密位于账号菜单。
- `/organizations/:tenantId/projects` 及 `/:projectId` 下的需求/任务/迭代/风险/周报/工时/设置：当前业务页面；任务详情按需打开。
- `/organizations/:tenantId/my-time`：侧栏名“工时”，包含七日投入、按项目归组记录、周表及逐条明细。
- `/organizations/:tenantId/developer-access`：左下角账号菜单“编码助手接入”，独立页面提供个人令牌、客户端配置/Skill 下载与仓库绑定；令牌明文不随离页或刷新保留。
- `/organizations/:tenantId/settings`：组织设置/成员/邀请/审计，入口位于左下角账号菜单；`/ai` 为组织 AI 设置，`/search`、`/notifications` 为搜索和通知。
- `/platform`：平台管理，按独立平台身份访问。
- `?view=all`：全部未完成任务；关闭页面后不保留无限游标页缓存。
- `/design-preview/*`：仅开发环境的原设计预览；正式页面不使用其Mock。

路由只在 `src/app/router.tsx` 装配；路径构建在 `src/lib/paths.ts`，导航元信息在 `src/app/navigation.ts`。`app.tsx` 只组合Provider和RouterProvider。

## 验证

按 [根约定](../AGENTS.md#验证范围) 默认只做最小充分检查。以下命令均在 `web/` 执行；根据本次改动选用并替换路径，不将示例整段作为固定清单：

```sh
pnpm typecheck
pnpm exec eslint src/features/notifications/notification-list-page.tsx --max-warnings 0
pnpm exec prettier src/features/notifications/notification-list-page.tsx --check
pnpm test src/features/notifications/notification-list-page.test.tsx -t 'opens the source'
```

日常页面改动优先用 ego-browser 验收受影响的布局与关键交互，不默认再运行 Playwright E2E。通常选择一个代表性视口，响应式变化再补相关尺寸；只改文档、注释或产物路径时不增加页面验收。工具不可用时说明限制并按 [根约定](../AGENTS.md#验证范围) 使用现有浏览器，不自动升级为全套 E2E。

先明确本次行为、验收点及主要风险，只为未覆盖项补证据；组件、浏览器和接口结果按各自实际覆盖复用，不因验证方式多而重复同一验收点。稳定后只针对本次 diff 自审，符合 [最小充分闭环](../AGENTS.md#验证范围) 即结束；不为小改动新增测试框架、镜像测试或无关回归。

`test` 运行 `src/**/*.test.{ts,tsx}` 单元/组件测试，可用文件路径及 `-t` 选用例；纯 UI 展示调整不运行单测，相关逻辑按需用单元/组件测试覆盖。`test:e2e` 运行 `e2e/` 浏览器测试，仅在本次涉及的高价值流程需要可重复自动回归时按需选少量用例，如登录/会话恢复、跨页面保存与版本冲突、核心状态流转。已有 ego-browser、组件或 E2E 结果充分覆盖同一验收点时，不叠加重复验证；需要不同层次的证据时只补未覆盖部分。后端权限与数据规则仍按服务端要求验证。

以下仅为按需 E2E 示例，不是日常页面验收的固定后续步骤：

```sh
PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e e2e/ai-streaming.spec.ts --grep 1440 --workers 1
```

同一批修改稳定后统一检查；共享状态或常量调整先检查类型，再选直接相关行为用例，不默认遍历所有引用 feature。`build` 只在根约定的构建触发条件下执行，`api:check` 只在契约相关变化或完整检查时执行；内部重构不默认触发两者。

`build` 为 `tsc -b && vite build`，已覆盖与 `typecheck` 相同的 TypeScript 工程；同状态构建通过后不另跑类型检查。无需构建时运行一次 `typecheck`，不以脱离项目配置的单文件 `tsc` 代替。已通过的相关检查只在源文件、依赖、配置、环境或相关失败发生变化时重跑；跨会话结果须有可核验代码基线。命令输出保留结论和必要错误，不反复输出成功日志。

发布前或用户要求完整检查时，静态、构建、单元/组件与契约检查使用以下集合；浏览器验收及少量 E2E 仍按上面的受影响范围选择，不隐含全量 E2E：

```sh
pnpm lint
pnpm format:check
pnpm build
pnpm test
pnpm api:check
```

用户明确要求全量浏览器回归时再执行 `pnpm test:e2e`；页面验收、E2E 与后端接口/数据库验证分别说明实际覆盖范围。

`build` 已包含 `tsc -b` 类型检查，同一状态无需先单独运行 `typecheck`；日常不构建时使用 `typecheck`。后续只重跑相关代码、依赖、配置或环境变化影响的检查，文档收尾不重跑组件测试或构建。

E2E 需要可用浏览器。本机已验证 Chrome 可用时优先设置 `PLAYWRIGHT_CHANNEL=chrome`；PowerShell 使用 `$env:PLAYWRIGHT_CHANNEL = 'chrome'` 后执行命令。需要 Playwright Chromium 且尚未安装时执行 `pnpm exec playwright install chromium`，不反复尝试已知缺失版本。环境不满足时记录未执行项。

常规 E2E 由 [Playwright 配置](playwright.config.ts) 启动 Vite，业务请求通过各用例的 route 或 [共享 mockApi](e2e/support/api-fixture.ts) 拦截，部分流场景使用本地 HTTP 桩；不启动真实应用后端或访问共享开发库。这些前端契约/交互验证与真实专用测试库联调分别记录，不能混称真实 API 测试。

测试截图使用 `testInfo.outputPath(...)` 写入当前用例的 Playwright 输出目录（当前配置为 `docs/temp/playwright/`，可用 `--output` 指定），随用例、并行 worker 和重试隔离，不再维护仓库中的固定截图证据目录。默认测试产物忽略规则见 [根 .gitignore](../.gitignore)。

真实联调辅助脚本是 `server/scripts/browser-fixture.mjs`，严格要求 `TEST_DATABASE_URL` 指向 `krflow_test` 专用库，使用3001或3100端口、唯一合成用户/组织及私有临时凭据文件。终止该进程会清理自身记录；不reset/drop数据库，不用于演示或生产初始化。

## API与认证

`web/openapi.json` 与服务端生成快照同步，`src/lib/api/schema.d.ts` 由命令生成，不手写。成功响应统一为 `{code:0,data,message,success,requestId}`，由 `src/lib/api/client.ts` 的 `expectApi` 集中解包，错误由 `apiError` 解析同一外壳并保留真实 HTTP 状态。

导出、同步、生成和只读检查统一按 [根 README 的接口契约流程](../README.md#接口契约) 执行。`api:check` 只检查前后端快照与生成类型；后端源码与服务端快照是否一致由 `openapi:check` 检查，不能只凭前端检查通过判断契约已同步。

access token仅存内存，refresh由HttpOnly Cookie承载；跨标签Cookie认证写串行，广播只含退出/凭据变化。401的可重放读取最多刷新/重放一次；写操作不盲重试。403取消旧范围请求、清受限数据并显示权限错误，不退出全局账号。

当前通用 Markdown 编辑器为 TipTap 3.33.0（`@tiptap/react` + `@tiptap/markdown`），正文以版本化 Tiptap JSON 保存，后端派生 Markdown 供 AI、导出与检索使用；旧 Markdown 正文、PRD、评论与 AI 流式回答统一经 TipTap 只读视图展示。阅读端保留 CommonMark/GFM、六级标题、公式、脚注、Mermaid 和受保护附件；Markdown 只在内存中转换，接口与历史数据不变。公式、脚注与四至六级标题属于阅读兼容，不扩大现有编辑保存契约。需求详情提供 MD 资料、专用 HTML 隔离预览和统一 AI 助手入口；原拆解独立页面支持持久个人会话、需求澄清、手选 PRD、覆盖评估、草稿保存与人工确认创建。交互采用 shadcn 官方 AI Elements Base UI 组合，正文沿用安全 Markdown。工作台按需只读详情仍保留自身的简要说明展示，不等同于完整需求详情。开发规范见 [docs/development.md](docs/development.md)。

## 业务交互

- 任务页通过 URL 切换列表/四列看板；任务列表与看板列使用虚拟滚动，每列独立分页及有限页缓存。拖动或菜单推进状态，取消和重开须确认；详情支持编辑、全屏及未保存保护，具体 UI 规则见 [系统 UI 风格规范](docs/ui-design.md)。
- 工时支持录入、周表、汇总与 Excel 导出，录入参数在组织设置维护；列表导出透传当前筛选。项目标签可在需求/任务详情分配和列表筛选；任务支持单层子任务。
- 需求验收标准参与读写、AI 上下文与 SpecFlow REST。个人需求分析、任务拆解、周报和风险建议支持流式预览；完整校验后才转正式结果。停止或关闭面板中止连接；断流保留原幂等键和输入，先回查原请求。
- 编码助手入口位于组织账号菜单，组织管理员开启接入后可创建/列出/撤销个人组织令牌；仅分发 SpecFlow REST Skill，支持独立需求资料维护、任务拆解、用例生成/执行与简短回写，以及本人任务/缺陷维护与交付；清单保存、交付和用例永久删除须确认。全部入口遇语义/逻辑不明确时停止澄清。MCP 服务已禁用（HTTP 410），旧 AI 测试批次入口停用，网页人工测试保留。安装与使用见 [接入说明](docs/developer-access.md)。

以上描述为当前实现概况。Mock、真实后端联调、云服务及生产部署分别验证，不从页面实现或局部检查推导完整验收通过。
