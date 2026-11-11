# AIFlow Server

NestJS 12 / Fastify 5 / Prisma 6 / MySQL，使用 TypeScript strict、ESM、Zod 4 和 Vitest；版本以 package.json 和锁文件为准。业务按模块组织，覆盖身份与多租户授权、项目协作、需求/任务/迭代、测试/缺陷、工时、AI、附件与 SpecFlow REST。开发遵循 [根约定](../AGENTS.md) 与 [后端约定](AGENTS.md)。

## 本地启动

本应用 `.nvmrc` 固定 Node 22.23.4，pnpm 10.33.4；兼容范围以 `package.json` 为准。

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
- 成功与错误统一返回 `{code,data,message,success,requestId,errors?,aiRequestId?}`，保留真实 HTTP 状态；204、Excel/附件流和健康检查不套壳。Excel 下载中途失败终止连接。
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

数据结构以 [Prisma schema](prisma/schema.prisma) 和 [迁移目录](prisma/migrations) 为准；目标库是否已应用须通过 `db:migrate:status` 核对。迁移保留历史，使用 `migrate deploy` 发布，不对共享环境 reset/db push。生产迁移单独使用 DDL 账号，运行服务使用 DML 账号。数据库连接池示例每副本 10；副本总连接另计迁移和运维余量，以目标环境实际配置为准。

启动新版本前应用待执行迁移，包括需求资料、验收标准、标签/子任务、富文本及编码助手等相关增量；不根据源码存在推断目标库已就绪。HTML 交互稿使用 parse5 静态解析与独立来源隔离预览，配置见 [部署说明](../deploy/README.md)。

集成测试只允许显式 `TEST_DATABASE_URL` 指向 `krflow_test` 或 `krflow_test_*`，测试只清理各自 fixture。开发/测试库检查与生产 MySQL 8.4 兼容性验证分别执行。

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

## AI 与编码助手

个人需求分析、任务拆解、周报及风险建议提供认证 POST SSE，沿用请求幂等、来源/权限重验、取消与用量记录，保留原 JSON 接口。应用发送 `X-Accel-Buffering: no` 和 15 秒心跳；反向代理须支持逐块转发并按实际请求预算配置读取超时，实际 HTTPS 链路需单独验证，见 [部署说明](../deploy/README.md)。

编码助手仅提供 SpecFlow REST Skill：PAT 兑换短期开发者 JWT，组织开关、当前成员资格及项目权限实时校验。支持需求上下文、当前项目可选迭代查询、创建本人负责的需求及 PRD/HTML 资料、技术方案、确认导入、本人任务回写及本人缺陷修复；版本与幂等机制保留，缺陷标记已修复后由网页人工复测关闭。安装与操作边界见 [接入说明](../web/docs/developer-access.md)。

`/api/mcp` 固定返回 HTTP 410 / MCP_DISABLED，旧 aiflow-development 与 aiflow-planning 不再分发；原 MCP 的 AI 测试执行入口已停用。隔离测试中的历史协议兼容实现不代表发布服务开放 MCP。

源码、契约导出或局部测试通过不代表生产验收。真实模型/七牛、MySQL 8.4、多副本、备份恢复和容量须在相应环境验证。

SpecFlow 个人组织 Token：每名成员在一个组织内最多一个未撤销且未过期的 Token，创建按成员锁保护并使用 ReadCommitted 避免等待后的旧快照；不同成员、组织独立。列表仅返回可用 Token。DELETE 软撤销并清除明文，保留审计及历史关联，父 Token 校验使既有开发者 JWT 立即不能继续调用。过期或删除后允许重建；已有历史多 Token 不自动撤销。
