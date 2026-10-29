# R06 纯数据库事务有限重试

## 目标与边界

修复[外部复核 R06](backend-review-recheck.md)的项目/评论工程策略差异，关联REQ-002/003/004/012/014、AC-005/042/052/079/093/098、B-01/05/09/10与architecture §4.1。抽取现有评论模块的策略为小函数，项目回调事务复用；不建立通用事务框架，不重跑任何模型或七牛网络请求。

## 行为与验收

仅真实Prisma KnownRequestError的P2034，或P2010携带MySQL原生1213/1205时，整体回滚后最多重试两次（总共最多三次尝试）。每次重新开启事务并执行完整回调，回调内实时校验身份/资格/归档/状态/版本与幂等；不复用上次事务的授权结果。版本/状态/权限、唯一约束、查询预算和其他依赖错误不重试。

重试耗尽时原异常继续传给ProblemFilter，原生1213/1205与P2034稳定返回409 STATE_CONFLICT，不泄露SQL/参数。业务VERSION_CONFLICT、FORBIDDEN、查询QUERY_TIMEOUT分别保留现有码。项目撤权的集合SQL、10s批量事务选项及数组形式的只读事务保持既有实现。

## 契约与数据影响

未增加API、DTO、数据库字段、索引、迁移或依赖。公共函数dbTransaction(db, action, options?)仅供纯DB回调使用；isRetryableDbTransactionError(error)与Filter共享精确分类。最多两次重试包含原评论模块既有策略；本次新增应用于ProjectsService的回调事务。外部Provider/Storage流程未改动。

容量期间的最终回归曾出现两次泛409，分别位于迭代关闭和任务创建；首次全量对应场景此前通过。只读引擎记录确认00:57:25测试库tasks/iteration_scope_events有INSERT间隙/插入意向死锁，但没有requestId关联，不能据此给两次409直接定因。为落实既有工程策略，将同一函数进一步用于任务/需求创建和修改、工作项四类命令、迭代创建/修改/删除及开始/重开/关闭，共13个纯DB写入口。每次尝试仍完整重验资格/状态/版本/幂等，普通读事务不改，既有5s/10s/close30s选项原样传入。

Filter对真实数据库完整性冲突增加databaseCode/nativeCode/requestId三项白名单告警，便于后续请求关联；不记录SQL、参数、异常原文或业务正文，也不改变HTTP状态/Problem响应。当前历史死锁的白名单证据为backend-innodb-deadlock-metadata.json。

## 最小任务

提取评论策略 → 项目回调复用/Filter映射 → 错误分类与新事务重验故障注入 → 真实MySQL死锁/回滚及两模块HTTP回归 → 记录证据。

## 验证结果

- 单元17/17通过：对恢复/耗尽、原生字符串或数字错误码、业务版本/状态/权限、唯一约束、查询截止及任意错误对象分别断言。该组使用未连接客户端和明确注入的错误；授权变化为受控回调状态，不冒充真实撤权竞态。
- 定向集成3文件28/28通过：Projects 9项、Comments 10项以及新增9项。新增组有1项真实MySQL对向行锁造成的死锁：两个事务合计3次尝试，最终两行都恰好累计两次；1项在真实事务写入后注入锁等待错误并耗尽3次，持久化行数为0；另7项在测试专用Controller中注入错误，经过真实Fastify/setupApp/ProblemFilter验证409/403/504/500映射和敏感详情不外泄。后7项不声称真实引擎故障。
- 既有项目/评论回归覆盖同版本并发唯一成功、幂等创建、通知去重、跨租户/非成员/归档拒绝、父对象删除竞争，以及大批量撤权原子性。未调用真实模型或七牛。
- 全局pnpm lint、pnpm build、目标Prettier和git diff --check通过。全局TypeScript检查通过。首次检查曾被并行改动的附件测试扩展事务客户端类型阻断；其owner修复后已实际复跑通过。

原始[单元结果](../evidence/db-transaction-unit-results.json)、[真实HTTP/DB及故障注入结果](../evidence/db-transaction-regression-results.json)与[验证清单](../evidence/db-transaction-validation.json)分别保留。仅验证专用krflow_test MySQL8.0.30库，不由这些结果推导生产MySQL8.4、自然死锁频率、多副本或容量达标。

## ProblemFilter 可读性整理（2026-10-29）

沿用本文及框架初始化的 Problem Details 契约，解决异常过滤器中多层三元表达式难以核对优先级的问题。状态和兜底错误码改为小函数提前返回，固定 HTTP 错误码使用映射表；数据库错误按 Prisma 类型收窄，HTTP 异常响应只读取一次。字段校验、业务错误、数据库故障的优先级及响应、白名单日志、限流头保持原行为；无 API、权限、业务状态、数据或依赖变更。

- 新增 `server/test/problem-filter.e2e-spec.ts`，通过真实 Nest/Fastify 生命周期注入异常，覆盖 HTTP 兜底、业务码及 AI 请求 ID、字段校验、CSRF、Prisma 初始化/查询超时/依赖/完整性冲突、敏感详情隐藏和 `Retry-After`。同一组 31 项用例在 Git HEAD 原实现与本次实现上均通过，临时基线文件已清理。
- `pnpm test:e2e test/problem-filter.e2e-spec.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm build` 及 `git diff --check` 均通过。
- 默认 Node 22.21.0 被 pnpm engines 检查拒绝；上述应用命令通过临时 Node 22.22.3 执行，满足 `server/package.json` 的版本范围，未修改项目运行时或依赖配置。
- 本次仅验证错误映射与真实 HTTP 处理，未连接数据库或调用云服务，不作为数据库故障、真实云联调或业务总回归的验收证据。
