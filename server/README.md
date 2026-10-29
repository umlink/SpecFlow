# AIFlow Server

NestJS 12 / Fastify 5 / Prisma 6 / MySQL。TypeScript strict、ESM、Zod 4及Vitest；版本以package.json和锁文件为准。业务接口按模块实现和真实测试，完整交付状态见[后端计划](../.project-flow/backend-plan.md)，不从工程构建通过推导所有验收已通过。

## 本地启动

Node 22 LTS，仓库.nvmrc固定22.23.4；本轮实际工具链为兼容的Node24.22.1/pnpm10.33.4。

```sh
pnpm install --frozen-lockfile
cp .env.example .env
# 编辑.env，配置本机数据库及独立随机JWT/CSRF密钥
pnpm db:generate
pnpm db:migrate:deploy
pnpm start:dev
```

默认127.0.0.1:3000。生产构建使用`pnpm build && pnpm start`；生产要求DATABASE_URL、认证密钥和HTTPS APP_ORIGIN。可选AI/七牛未配置时文本接口仍可运行；空可选Key不要作为生效环境变量。

- `/api/health/live`：仅进程；不访问数据库或外部服务。
- `/api/health/ready`：真实MySQL SELECT 1；数据库不可达503，不探测七牛/模型。
- 全局认证默认保护业务接口；当前资格在服务端重验。
- 成功与错误统一返回 `{code,data,message,success,requestId,errors?,aiRequestId?}`，保留真实 HTTP 状态；204、CSV/附件流和健康检查不套壳。CSV 中途失败终止连接。
- `TRUST_PROXY_CIDRS=[]`默认不信任转发头；部署仅信任专用Nginx地址，不直接公开server端口。

## 初始化与数据库

```sh
pnpm db:validate
pnpm db:check
pnpm db:migrate:status
pnpm platform:init
# 可选：设置DEMO_OWNER_PASSWORD后，显式新增独立演示组织
pnpm seed:demo
```

平台初始化/恢复从环境读取凭据，不在启动时覆盖账号。`seed:demo`仅新增固定演示组织`aiflow-demo`，重复执行不重置密码、角色、项目状态或用户编辑内容；与已有身份/标识冲突时失败，不覆盖真实记录。

35表及迁移保留历史，使用`migrate deploy`发布，不对共享环境reset/db push。生产迁移单独使用DDL账号、运行服务使用DML账号。数据库连接池示例每副本10；副本总连接另计迁移和运维余量。当前本机开发/测试连接实际为connection_limit=10、pool_timeout=2、connect_timeout=10；Compose独立配置connect_timeout=3，不能将部署模板视为本机配置已变更。

集成测试只允许显式TEST_DATABASE_URL指向`krflow_test`或`krflow_test_*`，测试只清理各自fixture。当前真实测试库为CynosDB MySQL8.0.30，不能代替生产MySQL8.4验证。

## 验证与契约

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm test:integration
pnpm build
pnpm openapi:export
```

OpenAPI来自实际Controller/Zod，不需要连接数据库即可导出；前端按导出快照生成类型。真实MySQL与并发、七牛/模型桩、外部真实联调、浏览器和容量测试分别记录。

[Compose、HTTPS、备份恢复和退出流程](../deploy/README.md) · [开发规范](docs/development.md)
