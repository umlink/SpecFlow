# AIFlow Server

NestJS 12 / Fastify 5 / Prisma 6 / MySQL。TypeScript strict、ESM、Zod 4及Vitest；版本以package.json和锁文件为准。业务接口按模块实现和真实测试，完整交付状态见[后端计划](../.project-flow/backend-plan.md)，不从工程构建通过推导所有验收已通过。

## 本地启动

本应用 `.nvmrc` 固定 Node 22.23.4，pnpm 10.33.4；兼容范围以 `package.json` 为准，历史运行版本见对应验证记录。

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

当前 Prisma schema 为 40 个映射模型，迁移目录 8 个；这是源码盘点，不表示目标库均已应用。迁移保留历史，使用`migrate deploy`发布，不对共享环境reset/db push。生产迁移单独使用DDL账号、运行服务使用DML账号。数据库连接池示例每副本10；副本总连接另计迁移和运维余量，以目标环境实际配置为准。

需求资料、个人分析与综合拆解增量已实现，包含 `generated_draft_count` 新迁移和 parse5 静态 HTML 解析。当前契约、真实检查范围和未验收项见[交付状态](../.project-flow/changes/delivery-status-sync.md)。已有通用附件真实七牛记录与新增需求资料用途的完整验收分别核对。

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

编码助手已接入组织级个人令牌、独立组织开关及 `/api/mcp`，当前27个工具（15只读、12写入，含任务规划创建与测试续租），覆盖上下文、按需评论/状态历史、本人任务回写、测试执行记录和缺陷处理。新环境仍需应用已有迁移，本轮无新增迁移；统一 Skill 已交付，真实对话及发布验收单列。契约及本轮验证见[规划 Skill 记录](../.project-flow/changes/openspec-planning-skill.md)与[按需读取记录](../.project-flow/changes/mcp-discussion-history.md)与[接入说明](../web/docs/developer-access.md)。

编码助手完整开发交付、原生客户端检查与尚未执行的验收见[收尾记录](../.project-flow/changes/developer-assistant-completion.md)。

需求验收标准字段已接入现有读写、AI及MCP链路，使用前目标数据库须应用新增迁移；实际验证见[交付记录](../.project-flow/changes/requirement-acceptance-criteria.md)。

个人需求分析、需求任务拆解、周报及风险建议均提供认证 POST SSE，沿用请求幂等、来源/权限重验、取消与用量记录，原 JSON 接口兼容。反向代理须允许逐块转发并将读取超时配置为高于140秒，不缓存/缓冲该路径。应用发送 `X-Accel-Buffering: no` 和15秒心跳，实际 HTTPS 代理仍须部署验收；见[流式交付](../.project-flow/changes/ai-streaming.md)。项目标签、单层子任务、最新关闭快照速度查询已接入；两份新迁移只应用 krflow_test，其他库运行新服务前需迁移，见[本轮交付](../.project-flow/changes/v11-remaining-development.md)。

SpecFlow 提供独立开发者REST与内置脚本Skill：PAT兑换短期开发者JWT，复用需求上下文、确认导入、本人任务回写及本人缺陷修复用例；缺陷标记已修复后由网页人工关闭，不依赖MCP。安装及验证边界见[接入说明](../web/docs/developer-access.md#specflow-内置-rest-skill)与[实施记录](../.project-flow/changes/specflow-skill-implementation.md)。
