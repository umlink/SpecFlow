# 后端公共逻辑与可读性整理

## 目标与边界

2026-10-29 按当前源码复核六项审查建议。关联 REQ-001/009、AC-001/031/085/086/091/093 及现有 Problem Details、事务重试和 Jobs 租约规范。采用普通函数、共享配置 schema 和模块内方法，不扩大业务能力或引入通用框架。

## 行为与验收

1. AI 模型额度确有两份 schema 且上限不一致：此前 `contextTokens=10000001` 启动校验通过，运行时返回 `503 AI_CONFIGURATION_INVALID`；另一模型的非法额度同样会阻断合法模型。统一使用配置层 schema，超限配置在启动时拒绝，错误只披露字段名，合法边界运行时接受。
2. `CookieWrite` 此前只声明 Swagger 头，CSRF 依赖另一份六条路径清单。现有路由没有确认的保护缺失；本次消除维护分叉，由装饰器统一声明保护和限流，原有六条路由的限流值保持。新增路径只需同一声明；Origin/CSRF 拒绝、合法请求和限流须经真实 Fastify 验证。
3. Filter、查询预算、事务重试确实重复解析 Prisma 元数据；共享原生错误码解析和超时判断，保留 Prisma 实例检查、P2010 重试前提、错误映射和各调用方策略。
4. AI availability 六层嵌套三元改为私有方法提前返回，保留禁用、缺配置、能力/供应商、密钥、配额、模型配置的判定顺序。
5. Provider 单项及列表响应存在相同字段映射；共享同文件纯函数，列表仍批量获取绑定，不新增逐项查询。
6. Jobs 两处失败结果推导改为私有方法；调用方等待失败落库完成才释放 busy，保留租约丢失、重试、耗尽结果及事务边界。

## 契约与数据影响

不新增路由、响应字段、依赖或迁移。唯一配置行为变化是过大的模型额度提前在启动时拒绝。重新生成 OpenAPI 后与原快照逐字节一致，前端类型不需重生成。

## 最小任务

复核源码和配置复现 → 共享 schema/错误解析 → 装饰器驱动 CSRF → 模块内分支与 mapper 整理 → 回归及契约核对。

## 验证结果

- 使用临时 Node 22.22.3（满足 engines）执行；未修改运行时或依赖配置。
- `pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm build`、`git diff --check` 通过。
- `pnpm test`：9 文件 43/43，通过；包括新增额度启动拒绝/合法边界及 Jobs 故障注入的租约丢失/重试/耗尽、失败落库期间不释放执行槽。
- `pnpm test:e2e`：3 文件 36/36，通过。新增声明式 CSRF 路由验证 Origin/令牌拒绝、合法请求和原限流配置并存；既有 31 项 ProblemFilter 故障注入及 4 项框架/契约测试通过。
- 构建后执行 `node dist/openapi-export.js` 成功；server 快照无差异，与 web 快照逐字节一致，web `pnpm api:check` 通过。
- `pnpm test:integration test/identity.integration-spec.ts test/recovery.integration-spec.ts test/jobs.integration-spec.ts test/ai-foundation.integration-spec.ts test/ai-revocation-regression.integration-spec.ts test/db-transaction.integration-spec.ts`：6 文件 81/81，通过，耗时 274.55 秒。覆盖专用 krflow_test 数据库上的认证/恢复、Jobs 租约、AI 配置/列表/可用性/撤销及数据库重试；供应商异常为受控桩或注入，不作为真实云故障证据。
- 未执行全部业务模块总回归、真实 AI/七牛、部署或容量验收。

## 第二步：公共错误码与静态约束收敛

按用户后续授权，先处理必须保持一致的高优先级定义，沿用原 REQ/AC 和契约：

- 十个跨领域 Problem 错误码集中到 `common/errors/error-codes.ts`，调用方引用同一对象，保留字面量类型；领域专用错误码仍由领域维护，`BusinessError` 暂保留字符串参数兼容这些领域码。本步没有把所有错误码或 HTTP 状态码重新注册成框架。
- 上传大小从轻量 `attachment-limits.ts` 共用，Fastify、响应 schema、文件校验和上传服务均使用相同的 20MiB；原 `file-validation.ts` 导出保留兼容。
- 认证模块统一 Access/Refresh 有效期、秒/毫秒换算、Cookie 名称/路径和 JWT issuer/audience。签发、校验、响应 expiresIn、Cookie maxAge 及 OpenAPI Cookie 名称共用同一定义。邀请和幂等记录的七天保留期继续独立。
- 通知类型/目标类型、AI 请求状态、迭代状态、任务/需求完整状态集合各按领域维护；工作项动作和工作台只提取各自允许的子集，不把同名跨领域状态合并。DTO 原导出保留，不修改状态流转表、SQL 条件、数据库默认值或历史迁移。

第二步已完成的验证：`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm build`、`git diff --check` 通过；单元 43/43、HTTP E2E 36/36 通过。构建后重新导出 OpenAPI，server 快照无差异，与 web 快照逐字节一致；web `pnpm api:check` 通过。认证/附件/通知/通知读取/迭代/AI 基础的六文件数据库集成 88/88 通过，耗时 297.48 秒；验证范围为专用 krflow_test 数据库与受控供应商桩，不代表真实七牛/AI 联调或全业务总回归。
