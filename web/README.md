# AIFlow Web

React 19 / TypeScript / Vite 8 / React Router 7，沿用 shadcn Base UI / neutral 主题。包含工作台、项目、需求与验收标准、任务列表/看板、迭代、测试与缺陷、工时、风险/周报、组织/平台管理、需求资料和 AI 助手等业务页面。项目由根 Git 仓库统一管理，开发遵循 [根约定](../AGENTS.md) 与 [前端约定](AGENTS.md)。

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

```sh
pnpm lint
pnpm typecheck
pnpm format:check
pnpm build
pnpm test
pnpm api:check
pnpm exec playwright install chromium
pnpm test:e2e
```

常规E2E只启动Vite并拦截 `/api/` 请求，不启动后端或访问共享开发库。可通过 `PLAYWRIGHT_CHANNEL=chrome` 等选用已安装的浏览器。三档桌面截图和真实专用测试库联调分别记录，不能混称真实API测试。

真实联调辅助脚本是 `server/scripts/browser-fixture.mjs`，严格要求 `TEST_DATABASE_URL` 指向 `krflow_test` 专用库，使用3001或3100端口、唯一合成用户/组织及私有临时凭据文件。终止该进程会清理自身记录；不reset/drop数据库，不用于演示或生产初始化。

## API与认证

`web/openapi.json` 与服务端生成快照同步，`src/lib/api/schema.d.ts` 由命令生成，不手写。成功响应统一为 `{code:0,data,message,success,requestId}`，由 `src/lib/api/client.ts` 的 `expectApi` 集中解包，错误由 `apiError` 解析同一外壳并保留真实 HTTP 状态。

```sh
pnpm --dir ../server openapi:export
cp ../server/openapi.json ./openapi.json
pnpm api:generate
pnpm api:check
```

PowerShell 复制快照可使用 `Copy-Item ../server/openapi.json ./openapi.json`。

access token仅存内存，refresh由HttpOnly Cookie承载；跨标签Cookie认证写串行，广播只含退出/凭据变化。401的可重放读取最多刷新/重放一次；写操作不盲重试。403取消旧范围请求、清受限数据并显示权限错误，不退出全局账号。

当前通用 Markdown 编辑器为 TipTap 3.33.0（`@tiptap/react` + `@tiptap/markdown`），正文以版本化 Tiptap JSON 保存，后端派生 Markdown 供 AI、导出与检索使用；旧 Markdown 正文、PRD、评论与 AI 流式回答统一经 TipTap 只读视图展示。阅读端保留 CommonMark/GFM、六级标题、公式、脚注、Mermaid 和受保护附件；Markdown 只在内存中转换，接口与历史数据不变。公式、脚注与四至六级标题属于阅读兼容，不扩大现有编辑保存契约。需求详情提供 MD 资料、专用 HTML 隔离预览和统一 AI 助手入口；原拆解独立页面支持持久个人会话、需求澄清、手选 PRD、覆盖评估、草稿保存与人工确认创建。交互采用 shadcn 官方 AI Elements Base UI 组合，正文沿用安全 Markdown。工作台按需只读详情仍保留自身的简要说明展示，不等同于完整需求详情。开发规范见 [docs/development.md](docs/development.md)。

## 业务交互

- 任务页通过 URL 切换列表/四列看板；任务列表与看板列使用虚拟滚动，每列独立分页及有限页缓存。拖动或菜单推进状态，取消和重开须确认；详情支持编辑、全屏及未保存保护，具体 UI 规则见 [系统 UI 风格规范](docs/ui-design.md)。
- 工时支持录入、周表、汇总与 Excel 导出，录入参数在组织设置维护；列表导出透传当前筛选。项目标签可在需求/任务详情分配和列表筛选；任务支持单层子任务，迭代列表展示最新关闭快照速度图。
- 需求验收标准参与读写、AI 上下文与 SpecFlow REST。个人需求分析、任务拆解、周报和风险建议支持流式预览；完整校验后才转正式结果。停止或关闭面板中止连接；断流保留原幂等键和输入，先回查原请求。
- 编码助手入口位于组织账号菜单，组织管理员开启接入后可创建/列出/撤销个人组织令牌；仅分发 SpecFlow REST Skill，支持上下文读取与本人任务/缺陷回写，完成须明确确认。MCP 服务已禁用（HTTP 410），原 AI 测试执行入口已停用，网页人工测试保留。安装与使用见 [接入说明](docs/developer-access.md)。

以上描述为当前实现概况。Mock、真实后端联调、云服务及生产部署分别验证，不从页面实现或局部检查推导完整验收通过。
