# AIFlow Web

React 19 / Vite 8 / React Router 7，沿用 shadcn Base UI / neutral 主题。项目、需求、虚拟任务列表、迭代、工时、风险/周报、组织/平台管理及需求资料/AI 助手等业务页面已实现；正式任务看板等剩余项与各阶段验收边界见[当前交付状态](../.project-flow/changes/delivery-status-sync.md)。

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

`web/openapi.json` 与服务端生成快照同步，`schema.d.ts` 由命令生成，不手写；当前数量见[交付状态](../.project-flow/changes/delivery-status-sync.md)。成功响应统一为 `{code:0,data,message,success,requestId}`，由 `src/lib/api/client.ts` 的 `expectApi` 集中解包，错误由 `apiError` 解析同一外壳并保留真实 HTTP 状态。

```sh
pnpm --dir ../server openapi:export
cp ../server/openapi.json ./openapi.json
pnpm api:generate
pnpm api:check
```

access token仅存内存，refresh由HttpOnly Cookie承载；跨标签Cookie认证写串行，广播只含退出/凭据变化。401的可重放读取最多刷新/重放一次；写操作不盲重试。403取消旧范围请求、清受限数据并显示权限错误，不退出全局账号。

当前通用 Markdown 编辑器为 TipTap 3.33.0（`@tiptap/react` + `@tiptap/markdown`），正文以版本化 Tiptap JSON 保存，后端派生 Markdown 供 AI、导出与检索使用；旧 Markdown 正文兼容读取，PRD 与 AI 流式回答继续复用安全 Markdown 渲染组件。需求详情提供 MD 资料、专用 HTML 隔离预览和统一 AI 助手入口；原拆解独立页面支持持久个人会话、需求澄清、手选 PRD、覆盖评估、草稿保存与人工确认创建。交互采用 shadcn 官方 AI Elements Base UI 组合，正文沿用安全 Markdown。工作台按需只读详情仍保留自身的简要说明展示，不等同于完整需求详情。开发规范见 [docs/development.md](docs/development.md)。

工时录入/汇总及 Excel 入口已实现，录入参数在组织设置维护。最新工时与工作台布局已有针对性 Mock 浏览器/只读真实页面记录；最终 UI 微调按用户要求未追加验证，见[工时记录](../.project-flow/changes/frontend-timesheets.md)、[工作台记录](../.project-flow/changes/frontend-login-workbench.md)及[概览记录](../.project-flow/changes/project-overview-redesign.md)。

正式任务看板与列虚拟化、Excel 当前列表筛选透传、[AI 提示词虚拟预览](../.project-flow/changes/ai-template-preview.md)均已实现并有局部验证。云服务与生产部署验收单列，不将 Mock 成功视作真实联调。

编码助手入口位于当前组织左下角账号菜单，可创建/列出/撤销个人组织令牌；组织管理员在组织设置开启接入。支持上下文读取及本人任务回写，完成须先明确确认；统一 Skill 与安装入口已交付，真实对话及发布验收单列，使用前须应用令牌切片的后端迁移，见[接入说明](docs/developer-access.md)。

编码助手完整开发交付、原生客户端检查与尚未执行的验收见[收尾记录](../.project-flow/changes/developer-assistant-completion.md)。

需求验收标准字段已接入现有读写、AI及MCP链路，使用前目标数据库须应用新增迁移；实际验证见[交付记录](../.project-flow/changes/requirement-acceptance-criteria.md)。

个人需求分析、需求任务拆解、周报和风险建议均支持流式纯文本预览；完整校验后才转正式结果，周报保存一次、风险正文临时展示。停止或关闭面板中止连接；断流保留原幂等键和原输入，先“回查原请求”。周报同标签页恢复日期范围。项目设置维护标签，需求/任务详情分配、列表筛选；任务详情支持单层独立状态子任务及只读汇总，迭代列表提供最新关闭快照速度图。实际验证见[本轮交付](../.project-flow/changes/v11-remaining-development.md)。

任务页现支持 URL 的列表/正式四列看板切换；看板每列独立分页、总数、最多 10 页缓存与虚拟滚动。可拖动手柄或用菜单推进；取消和重开须确认，已完成不能直接拖回执行态。卡片详情可编辑/全屏，关闭保留位置并保护未保存输入。规则、检查与生产验收边界见 [看板交付](../.project-flow/changes/task-board.md)。

当前编码助手仅分发 SpecFlow REST Skill；两个旧 Skill 已移除，MCP 服务已禁用（HTTP 410）。安装与使用见[接入说明](docs/developer-access.md)。
