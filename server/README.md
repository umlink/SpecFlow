# AIFlow Server

使用最新 Nest CLI（本次解析为 12.0.11）生成 ESM 工程，采用 NestJS 12.3.2 + 配套 Fastify 5.12.7、TypeScript 6、Vitest 5。沿项目规范使用 ESLint；不启用 CLI 的外部 Observe/部署服务。

## 启动

最低支持 Node 22 LTS；当前锁定 Node 22.23.4、pnpm 10.33.4。

```powershell
nvm use 22.23.4
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm start:dev
```

默认监听 127.0.0.1:3000。运行时配置统一由 ConfigModule 校验。生产构建启动：

```powershell
pnpm build
pnpm start
```

## 当前接口

- GET /api/health/live：仅表示应用进程存活。
- 未知查询字段返回 400 FIELD_VALIDATION；未实现路由返回 404。
- 错误使用 application/problem+json，包含 code/requestId；日志不记录查询值或认证头。
- 当前没有数据库、JWT/业务授权、七牛、AI 或后台任务；没有数据库 readiness 接口。

Zod 4 作为输入/输出 schema，使用 NestJS 12 内置 StandardSchemaValidationPipe、StandardSchemaSerializerInterceptor 以及 Swagger 12 的 standardSchema 支持，不安装仅声明支持 Nest 11 的 nestjs-zod。

## 验证与契约

```powershell
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm test:e2e
pnpm build
pnpm openapi:export
```

HTTP 测试使用真实 Nest/Fastify 生命周期与 inject。OpenAPI 3.1 从实际 Controller/schema 导出至 openapi.json；导出不监听端口或访问数据库/云服务。前端需同步快照后生成类型。

数据库迁移、Testcontainers、seed 脚本随持久化用例建立；本工程没有占位成功命令。业务开发仍须遵守默认认证和实时授权要求。

开发规范见 [docs/development.md](docs/development.md)，版本以 package.json 和 pnpm-lock.yaml 为准。
