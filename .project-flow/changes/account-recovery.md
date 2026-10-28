# BE-03 平台初始化与账号恢复

## 目标与边界

关联REQ-001/011/016、AC-077、B-02/B-09/B-10与ST-30。平台人工核验后签一次恢复链接；公共消费后撤全部旧会话且不登录。平台自身恢复通过服务器权限命令，不提供HTTP管理员后门或默认密码。不改成员权限策略或数据库结构。

## 行为与验收

签发先验证当前平台身份和会话，再按ID序锁操作者/目标用户，撤旧未用链接并签30分钟随机令牌。消费锁用户后锁token，重验状态/期限，再同事务改密、递增tokenVersion、消费本链接、撤其他链接和会话、写审计；旧链接替代、二次消费、改密竞争均拒绝。失败审计不记录token或密码。

## 契约与数据影响

- POST `/api/platform/password-resets`：`userIdentifier,verifiedReason`；201 `{resetUrl,expiresAt}`，链接为APP_ORIGIN下 `/password-reset#token=...`，Cache-Control=no-store。只有当前platform_admin可调用；租户管理员403，目标不存在404/不可用409。
- POST `/api/auth/password-resets/complete`：`token,newPassword`；204，无新会话。非法/已用/撤销/过期统一400 `INVALID_RESET_TOKEN`。沿setupApp的Origin/CSRF与IP限流，输入/响应由Zod导出。
- CLI `platform-admin.mjs init|recover`：仅环境变量 `PLATFORM_ADMIN_EMAIL/USERNAME/PASSWORD`；recover额外要求`PLATFORM_ADMIN_RECOVERY_REASON`。init幂等不覆盖旧密码或提升普通账号，recover只作用于已有平台管理员、撤旧凭据并审计。无真实默认值；不自动恢复全局停用账号。
- 复用既有users/reset/refresh/audit表，不增加迁移；不向日志输出凭据/链接。实际OpenAPI同步由主集成任务执行。

## 最小任务

恢复服务/Controller/CLI → 真实Fastify+MySQL集成 → 质量检查 → 契约导出与前端类型同步。

## 验证结果

已使用独立 `krflow_test` 验证，仅创建/清理随机fixture，没有reset/drop或修改共享开发库。

- `pnpm exec vitest run --config vitest.config.integration.ts test/recovery.integration-spec.ts`：10项真实Fastify/MySQL集成通过。覆盖初始化幂等不覆密码/不提升普通用户、非平台先拒绝、A/B恢复链接替代与一次消费、同token并发仅一成功、过期拒绝及失败审计、恢复与正常改密竞争、正常改密确定撤旧恢复链接、旧Actor平台角色重验、服务器恢复撤会话/链接、Origin/CSRF/IP限流。只验证后端，不宣称已验证浏览器fragment提取。
- `pnpm typecheck`、本模块定向ESLint/Prettier、`pnpm build`与`git diff --check`：通过。
- 编译后真实CLI烟测（环境变量注入独立测试库及随机生成密码）：init首次创建、第二次init不覆盖原hash、recover更新密码并tokenVersion+1，均通过；输出不含注入密码。随后仅清理该CLI测试账号及其审计。
- CLI只打印成功摘要或脱敏错误名；真实开发/生产平台账号未创建、密码未改动。公共恢复无refresh/access签发；测试确认204无会话Cookie。
- OpenAPI导出及前端类型同步由主集成任务执行，未在本子任务中冒充已完成。没有七牛/模型调用、数据库结构变化或部署。

