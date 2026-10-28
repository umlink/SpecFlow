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
- 已接入 Prisma 6.19.3 与共享 PrismaService；尚无 JWT/业务授权、七牛、AI 或后台任务，也没有数据库 readiness HTTP 接口。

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

## 数据库与 Prisma 6

先将连接串配置到本机 `.env` 的 `DATABASE_URL`（Git已忽略），不要提交真实凭据。凭据中的保留字符按URL规则编码；连接池上限通过 `connection_limit` 设置，示例为每副本10。连接加密能力由实例和连接参数决定，不能把Prisma连接成功等同于TLS已启用。

```sh
pnpm install --frozen-lockfile
pnpm db:generate
pnpm db:validate
pnpm db:check
pnpm db:migrate:status
pnpm db:migrate:deploy
```

`db:check`只读输出库名、版本、字符集和表名，不输出连接串。首次空库应用已提交迁移 `20261028000100_initial_schema`，建立35张表及Prisma迁移记录；没有默认账号或演示数据。已有库先核对迁移来源和备份，不运行reset/db push。后续开发生成新迁移使用 `pnpm db:migrate:dev --name <change>`，须指向可丢弃的开发库及独立shadow库，不能对共享实例其他数据库运行reset。

schema是Prisma类型和结构的来源，ID由业务层按UUIDv7提供。初始迁移另含Prisma不能表达的ngram解析器、列比较规则和CHECK，后续迁移须复核并保留，不覆盖已应用迁移。应用模块按需导入DatabaseModule取得同一PrismaService；懒连接保障OpenAPI导出/进程存活不要求数据库在线，首次业务查询仍必须处理数据库故障。事务默认maxWait=200ms、timeout=5s，批量原子用例可按架构单独配置，不持事务等待外部网络。

本次实测开发库为腾讯云CynosDB MySQL `8.0.30-cynos`，ngram_token_size=2；与文档生产MySQL 8.4基线不同，8.4部署/性能与并发仍待另验。实现及检查结果见 [数据库初始化记录](../.project-flow/changes/database-bootstrap.md)。本机验证使用兼容的Node 24.22.1/pnpm 10.33.4，未改仓库.nvmrc；原指定22.23.4本轮nvm下载未成功。

Testcontainers与seed随业务用例建立；业务开发仍须遵守默认认证和实时授权要求。

开发规范见 [docs/development.md](docs/development.md)，版本以 package.json 和 pnpm-lock.yaml 为准。
