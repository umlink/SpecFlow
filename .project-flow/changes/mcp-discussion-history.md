# MCP 契约修正与按需讨论读取

## 目标与边界

按用户授权修正 MCP 工具数量及测试续租注解，并补齐需求、任务、缺陷的评论和状态历史读取。关联 V11-16-AC-03/04/09/10、REQ-003/004/012；沿用 B-01/05/09/10，不新增评论写入、状态动作或权限。

## 行为与验收

- 新增只读 `list_comments`、`list_status_history`，按显式对象独立分页读取，不默认拼入详情响应。
- 两工具使用 `projectId`、`documentType`（requirement/task/defect）、`documentId`、可选 `limit`（1～100，默认20）及 `cursor`；组织来自令牌。
- 复用现有业务服务、对象存在性校验、稳定倒序和作用域绑定游标。评论排除已删除内容，附件仅返回引用；状态历史保留现有类型差异，缺陷额外返回结论、原因和来源。
- 复用 MCP 响应外壳 `{dataAsOf,data}`、1MiB预算与响应前资格重验。可读他人有权对象和归档项目；未加入项目、跨组织/项目、无效对象/游标及失权拒绝；读取不修改状态、评论或通知。
- 评论只在用户授权的 MCP 编码助手流程中按需外发；不改变 B-07 对服务端内置 AI 能力的白名单。
- `heartbeat_my_test_run` 实际更新租约，声明为非只读、非幂等，并使用写结果包装，保留业务续租和授权规则。
- 当前24工具修正后新增2工具，共26个：15只读、11写入（含续租）。文档、Skill及工具发现测试同步。

## 契约与数据影响

仅 MCP 工具增量与元数据修正；无 REST、表、迁移、依赖或网页交互变更。现有已发布 Skill 需更新后使用新增工具，旧宿主不支持时说明未读，不能绕过权限获取正文。

## 最小任务

1. 复用 Comments/Requirements/Tasks/Defects 服务提供两个分页读取工具。
2. 修正续租元数据与写结果边界，增加真实 Fastify/MySQL 的发现、分页、隔离与拒绝场景。
3. 同步接入文档、Skill、规格、API说明和交付入口。

## 验证结果

- Node `v22.23.4`、`corepack pnpm 10.33.4`；默认 PATH 的 pnpm 11 触发依赖脚本检查失败，改用项目声明的 Corepack 版本，未修改依赖或 lockfile。首次检查的 Prisma Client 与当前 schema 不一致，执行已有 `corepack pnpm db:generate` 后恢复；未运行迁移或修改共享开发/生产数据库。
- `corepack pnpm typecheck`、改动三个 TS 文件的 `eslint --max-warnings 0`、`corepack pnpm test` 通过；单元测试20文件79项。
- `corepack pnpm exec vitest run --config vitest.config.integration.ts test/developer-access.integration-spec.ts test/developer-task-writeback.integration-spec.ts test/testing-lifecycle.integration-spec.ts test/defects.integration-spec.ts`：真实 Fastify/专用 `krflow_test`，4文件51项通过。覆盖工具发现/26工具与15只读注解、三类对象同时间戳分页、跨对象/工具游标拒绝、删除评论过滤、他人对象/归档可读、无效对象/项目错配/跨组织/撤权拒绝，以及既有回写、测试和缺陷回归。此前单文件首轮19通过/1失败：新缺陷夹具编码不符合既有业务码规则，修正夹具后上述完整回归通过。
- 在上述运行启动后补充续租持久化场景，独立执行 `corepack pnpm exec vitest run --config vitest.config.integration.ts test/developer-access.integration-spec.ts -t 'renews a real claimed lease'`：1项通过、20项按筛选跳过；验证有效认领更新租约，未授权/错误认领/过期拒绝。两轮独立记录，不将跳过记通过或合并为一次完整运行。
- `corepack pnpm openapi:check`（含生产构建）及 Web `corepack pnpm api:check` 通过；REST 快照和生成类型未变化。
- 改动 TS、接入文档、随附 Skill 和本说明的 Prettier 检查通过；共享 spec/API 及 Server README 仅检查新增/替换片段，保留周边历史格式。Skill `quick_validate.py` 和 `git diff --check` 通过。

共享文档更新为 spec、api-contracts、delivery-status-sync、progress.json 及本说明；Server README、接入文档、随附 Skill 同步当前数量和新增读取流程。根 README.md 的既有用户修改未动。

本轮无页面交互/REST/迁移/依赖变化，未运行浏览器与真实模型/原生宿主对话、生产 HTTPS/多副本/容量验收；未修改用户已安装 Skill 或客户端配置，未重启开发服务、提交、推送或部署。新工具需发布更新后的服务并刷新工具发现；客户端使用新增流程需更新 Skill。

## 提交推送授权增量

用户随后明确授权提交推送本轮改动。仅包含本变更的源码、测试、接入文档、Skill 与共享记录，根 README.md 既有用户修改不纳入。前述“未提交/推送”为验证时状态，实际交付结果以 `dev-hotfix` / `origin/dev-hotfix` 的 Git 历史为准；未部署。
