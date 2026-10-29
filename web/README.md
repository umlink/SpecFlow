# AIFlow Web

React 19 / Vite 8 / React Router 7，沿用 shadcn Base UI / neutral 主题。当前已实现登录、组织选择和个人工作台首个业务切片，接入真实后端；其余业务页面按用例继续。实现与限制见[切片记录](../.project-flow/changes/frontend-login-workbench.md)。

## 启动

Node/pnpm版本以 `.nvmrc`、`package.json` 为准。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

访问 http://127.0.0.1:5173；开发代理默认将 `/api` 转发至 http://127.0.0.1:3000，后端需另行启动，`APP_ORIGIN` 应与前端访问地址一致。隔离联调可仅在Vite进程设置 `API_PROXY_TARGET`，此值不作为浏览器构建变量。

- `/login`：账号登录、字段错误、密码显隐及恢复说明。
- `/organizations`：组织选择、未加入/不可用状态。
- `/organizations/:tenantId/workbench`：四类任务摘要、全部未完成任务游标分页、我的需求、最近动态和只读详情。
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

`web/openapi.json` 与服务端生成快照同步，`schema.d.ts` 由命令生成，不手写。当前快照覆盖129个后端操作；成功响应统一为 `{code:0,data,message,success,requestId}`，由 `src/lib/api/client.ts` 的 `expectApi` 集中解包，错误由 `apiError` 解析同一外壳并保留真实 HTTP 状态。

```sh
pnpm --dir ../server openapi:export
cp ../server/openapi.json ./openapi.json
pnpm api:generate
pnpm api:check
```

access token仅存内存，refresh由HttpOnly Cookie承载；跨标签Cookie认证写串行，广播只含退出/凭据变化。401的可重放读取最多刷新/重放一次；写操作不盲重试。403取消旧范围请求、清受限数据并显示权限错误，不退出全局账号。

注册/邀请接受、账号改密与恢复表单、正式任务看板/虚拟列表等页面尚未实现；只读详情的描述暂按纯文本显示，不执行HTML。开发规范见 [docs/development.md](docs/development.md)。

工时入口：`/organizations/:tenantId/my-time`、项目“工时”页签及任务详情。支持逐条维护、周格、区间投入与累计偏差；本轮按用户要求未执行 E2E/浏览器联调，见[工时记录](../.project-flow/changes/frontend-timesheets.md)。
