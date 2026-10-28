# 技术栈版本兼容性记录

- 修订：r2，2026-10-28；来源 SRC-023，用户要求“那就同步改为新版本”。
- 当前决策以 [技术基线](tech-selection.md)、应用 package.json/lockfile 和 .nvmrc 为准。[原兼容性评估 r1](history/version-compatibility-review-r1.md) 保留为历史候选分析，不再作为初始化指令。
- 本次核对本机实际依赖与检查结果，不声称这些版本是未来的最新发布。

## 已采纳版本

| 范围 | 本机已安装组合 | 约束 |
| --- | --- | --- |
| 运行时 | Node 22.23.4、pnpm 10.33.4 | 最低支持 Node 22 LTS；server engines 当前要求 ^22.22.3 或 ^24.15.0，开发固定 .nvmrc；其他运行时须另行验证 |
| 后端 | NestJS 12.3.2、CLI 12.0.11、Fastify 5.12.7、Swagger 12.0.5 | ESM/NodeNext；不独立覆盖平台适配器的 Fastify 配套 |
| 后端校验 | Zod 4.6.7 + 原生 StandardSchemaValidationPipe/StandardSchemaSerializerInterceptor | Swagger 使用同份 Standard Schema；不依赖旧 nestjs-zod 适配层 |
| 语言 | web TypeScript 5.9.3；server TypeScript 6.0.3 | 两应用独立编译，以 OpenAPI 传递契约 |
| 前端 | React/ReactDOM 19.3.1、Vite 8.3.5、Router 7.18.5、Tailwind 4.3.3 | 本次不改 Router 8、Table 9 或编辑器选型 |
| 测试 | 两端 Vitest 5.0.5；web RTL 16.3.3/Playwright 1.64.1 | 后端真实 HTTP 测试使用 Fastify inject；MySQL 集成待持久化用例建立 |
| 代码质量 | web ESLint 9.39.5；server ESLint 10.13.0；Prettier 3.9.10 | 按各应用插件支持范围独立配置 |
| 日志 | pino 10.4.0、pino-http 11.0.0、nestjs-pino 5.3.1 | 保留 requestId 和脱敏要求 |
| 契约 | OpenAPI 3.1、openapi-typescript 7.13.0、openapi-fetch 0.17.0 | server 真实导出，web 快照及类型摘要校验；生成文件不手改 |

## 尚未采纳的候选

历史评估中的 pnpm 12、Router 8、Table 9、MDXEditor 4、Prisma 7、openai 7、部署镜像和其他新主版本仍是候选，不因本次版本同步自动纳入。Prisma 6/MySQL 8.4、MDXEditor 3、openai SDK 5、七牛官方 SDK 等业务选型保留，按实际用例安装和验证。

## 实际验证与限制

本轮 server `pnpm typecheck`、`pnpm test:e2e`（4 项真实 Fastify HTTP/契约测试）、web `pnpm typecheck`、`pnpm api:check` 已通过。覆盖存活探针、严格输入拒绝、未实现路由 404、真实 OpenAPI schema/错误媒体类型与前端生成类型一致性。

这些结果只证明当前最小框架链路。业务权限/状态、跨标签刷新、MySQL 并发/迁移、七牛上传补偿、模型和部署验收仍待实现执行。完整记录见 [本轮同步变更](changes/runtime-baseline.md) 与 [初始化任务](changes/framework-bootstrap.md)。
