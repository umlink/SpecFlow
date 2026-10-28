# 前后端最小框架初始化

## 目标与边界

按用户授权通过 nvm 切换至 Node 22 LTS，优先使用官方 CLI 建立 web/server 最小工程。关联全部 REQ 的工程前置条件，不实现业务 REQ/AC，不进入登录、租户、项目或 AI 功能开发。

本机实查 web/server 均受根 Git 仓库管理；本轮沿用现有布局，不自动拆仓。两个应用各自拥有 package.json 和 pnpm-lock.yaml，根目录不建立应用 package.json。

## 行为与验收

- web 可独立启动与生产构建，提供最小首页、路由/Query provider、Tailwind/shadcn 基础配置。
- 用户追加要求使用最新 Nest CLI；server 使用 CLI 12.0.11 的 ESM/TypeScript 6/Vitest 工程，配套 NestJS 12.3.2、Fastify 5.12.7 和 Swagger 12.0.5。Zod 使用 NestJS 12 原生 Standard Schema，移除不支持 12 的 nestjs-zod。
- 提供 `/api/health/live` 进程存活探针，运行时输入/输出校验及 Problem Details 错误。
- server 从真实 Controller/Zod DTO 导出 OpenAPI；web 使用仓内快照生成客户端类型，完成真实 HTTP 调用验证。
- 无数据库就绪探针、业务认证或云服务接入；不返回虚假数据库/业务成功。

## 契约与数据影响

仅新增公开的进程存活探针及其错误契约，无业务数据、权限或迁移影响。正式业务接口仍须按现有规范实现实时授权。

## 最小任务

1. nvm 运行时及 CLI 模板生成，保留现有文档/格式配置。
2. 对齐严格 TS、ESLint、pnpm、测试与构建版本；Vite 8 使用明确支持它的 Vitest 版本。
3. 后端最小 HTTP/配置/日志/OpenAPI，前端最小入口和生成类型。
4. 执行真实质量、构建、HTTP/契约与浏览器检查，更新阶段说明。

## 验证结果

已完成最小框架初始化；验证环境为 Windows、nvm Node 22.23.4、pnpm 10.33.4。后端 CLI 本次解析为 12.0.11，框架/适配器/测试包为 12.3.2，Fastify 为适配器配套的 5.12.7。

| 实际检查 | 范围 | 结果 |
| --- | --- | --- |
| `nvm install 22.23.4` / `nvm use 22.23.4` | 本机 | 安装、切换及版本核对通过 |
| 官方 CLI 生成 | 临时目录 → 应用目录 | create-vite 9.3.3 react-ts、Nest CLI 12.0.11 ESM、shadcn 4.23.0 Base UI/neutral 已实际执行；保留原 AGENTS/格式配置 |
| `pnpm install` / 冻结锁文件安装 | 两应用 | 严格 peer 检查通过，独立 lockfile；不忽略冲突。后端显式固定 webpack 5.112.2，满足 CLI 可选构建工具链中 schema-utils 的 peer 范围 |
| `pnpm lint` / `pnpm typecheck` | server / web | 已执行并通过；检查期间工作区还有独立 UI 任务持续编辑，后续变化需由对应任务复核 |
| `pnpm format:check` | server | 通过 |
| 初始化文件定向 Prettier 检查 | web | src/app、components、lib、styles、main、test、scripts、e2e、工程配置与文档通过 |
| `pnpm format:check` | web 全量 | 最近一次未通过：并行任务正在新增的设计预览文件存在格式问题；未删除或排除这些文件来制造通过 |
| `pnpm build` | server / web | 生产构建通过；仅证明当前框架和当时源码可构建 |
| `pnpm test` | server / web | 后端配置验证 2 项、前端 HTTP 客户端 2 项通过；客户端测试使用 fetch 桩，不能当作真实服务联调 |
| `pnpm test:e2e` | server | 4 项真实 Fastify inject/生命周期/契约测试通过，覆盖存活探针、严格输入拒绝、未实现路由 404、OpenAPI schema/媒体类型 |
| `pnpm openapi:export` / `pnpm api:generate` / `pnpm api:check` | 两应用 | 实际生成成功，server/web 快照逐字节一致，前端生成类型 SHA-256 与输入一致；没有手写 schema.d.ts |
| `PLAYWRIGHT_CHANNEL=msedge` + `pnpm test:e2e` | web + 编译后 server + Vite 代理 | 4 项通过；首页、路由回退、真实 HTTP 代理及 1440×900 / 1280×720 / 1024×768 视口。已查看截图，无页面脚本异常或水平溢出 |
| 文档本地链接、`git diff --check` | 初始化相关文件 | 链接及补丁空白检查通过 |

Playwright 配套 Chromium 下载因 CDN 连接重置失败，本次改用本机 Edge 完成浏览器验收；默认 CI 仍可安装配套 Chromium，也可显式指定已安装的浏览器 channel。E2E 自动构建后端并使用专用启动进程，不复用未知服务。

安装时固定 @testing-library/jest-dom 6.9.1，避开上游已弃用的 6.10.0；前端 ESLint 9 因 a11y 插件声明范围暂留，后端使用 ESLint 10。@scarf/scarf 的统计安装脚本未获准执行，不影响已验证的构建/测试功能。

## 交付文件与限制

- web：CLI 工程、路由与 Query provider、shadcn/Tailwind、请求客户端、API 快照/生成器、单元/浏览器测试、README 与独立锁文件。
- server：CLI 12 工程、Fastify、配置校验、pino 日志、原生 Zod 输入/输出校验、Problem Details、公开存活探针、OpenAPI 导出、单元/HTTP 测试、README 与独立锁文件。
- 共享文档：根 AGENTS、development、tech-selection、architecture、backend-tooling、兼容性记录与本说明已同步；初始化前技术基线保留为 history 快照。工作期间存在其他任务的规范同步、提交与 UI 编辑，保留其变更，不重置 Git 历史，不把其新增页面列为本任务交付。
- 尚无业务认证/实时授权、业务页面、数据库 schema/迁移/真实 MySQL 测试、七牛/AI 或 Docker 部署验收。本任务未执行部署或推送，未将整项目标记为业务完成。
