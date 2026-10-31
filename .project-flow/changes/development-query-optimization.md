# 11 万任务开发环境查询优化

## 目标与边界

关联 REQ-004/007/008、AC-009/019/020/022/083、NFR-005。修复已实测的项目概览、风险查询超时及优先级筛选慢问题。保持精确 total、稳定分页、租户/项目权限、归档与工时统计口径；不提高超时预算，不引入缓存或预计算统计。

## 行为与验收

- 同一开发项目 110,000 条任务，真实认证 HTTP 查询概览、风险与优先级筛选，记录预热后样本及失败率。
- 专用 MySQL 测试库核对六类风险、分页与精确总数、阈值实时生效、归档风险为空、失权/跨租户拒绝、周工时和全任务累计偏差。
- 优先级计数与 Prisma 参考查询逐个核对所有现有列表筛选；cursor 只影响取页，不影响总数。

## 契约与数据影响

无 API/字段/权限/状态变化。新增优先级排序、风险投影覆盖索引，扩展已有需求关联索引以覆盖项目范围和状态。两份追加迁移已应用开发库与专用测试库；第一份应用后通过执行计划发现需求关联检查仍需回表，因此以第二份迁移补齐，不改写已应用迁移。其他环境须先部署迁移再启动新代码。

## 最小任务与方案

1. 以真实 SQL 耗时和 EXPLAIN ANALYZE 分离取页、精确计数、风险分支与概览聚合成本。
2. 优先级计数保留同一授权事务/读视图，参数化 SQL 指定实测更快的覆盖索引，仅用于单独优先级筛选；组合筛选与其他计数、取页继续现有 Prisma 查询，复用唯一 where 以避免筛选规则重复。
3. 风险任务投影使用覆盖索引；工时超支从已聚合工时按任务主键关联；无任务需求检查使用覆盖作用域/状态的关联索引与相关 LIMIT 1 查询，避免反连接物化全部有效任务。详情仅取可见页。
4. 概览移除反复扫描的全量 task_facts 临时表；工时复用既有 projectTimeFactsRowsSql，状态和负载直接窄索引聚合，风险过载复用同一负载聚合，仍在同一 RepeatableRead 事务计算。
5. 对比同一数据量的 HTTP 性能，执行真实 MySQL 回归与后端质量检查。开发库实测不替代生产 MySQL 8.4、多副本或容量验收。

## 验证结果

- 真实认证 HTTP：全量路由每项 10 次均返回 200；任务列表中位数 485.8 ms，5 并发任务列表 20/20 成功，中位数 389.6 ms、最慢 659.4 ms。看板 todo 曾有单次 1156.5 ms 波动，不宣称所有列表样本都低于 800 ms。
- 最终独立补测：每项预热 1 次后测 30 次，三项均 30/30 成功。优先级筛选中位数/P95/最大值 379.7/393.6/402.3 ms；概览 1401.3/1504.0/1506.2 ms；风险 1162.9/1224.7/1226.2 ms。原概览/风险各 10/10 返回 504，现已消除该批数据上的稳定超时。概览 P95 仍略高于 1500 ms 设计目标，保留此限制。
- 最终真实 MySQL 分别运行：`test:integration test/insights.integration-spec.ts` 9/9；`test:integration test/task-board.integration-spec.ts test/carried-task-facts.integration-spec.ts` 5/5。涵盖精确总数、筛选、六类风险、分页、累计/区间工时、归档/失权/跨租户与执行预算拒绝。两次独立运行不冒充一次全库回归。
- `test`：17 文件、68 项通过；`typecheck`、`lint`、`format:check`、`build`、`db:validate`、`git diff --check` 通过。契约与前端未变，因此未重跑 Web/浏览器或导出 OpenAPI。
- 开发库与专用测试库已应用两份新迁移；生产未部署。开发中曾捕获并修正 SQL 索引提示位置错误、新增测试的布尔输入用法错误；上述结果均为修正后运行。
- 证据：[测量与验证](../evidence/development-query-optimization-validation.json)、[优化后 EXPLAIN ANALYZE](../evidence/development-query-optimized-plans.json)。可复测脚本：[development-query-benchmark.mjs](../evidence/development-query-benchmark.mjs)，根目录执行 `node --env-file=server/.env .project-flow/evidence/development-query-benchmark.mjs`；限定 krflow-dev 的 LOAD110K 合成项目，输出 `/tmp/krflow-speed-final-focused.json`，不打印认证令牌。
- 本次不构成生产 MySQL 8.4、多副本、持续负载或密集工时数据容量验收；新索引的写入吞吐影响亦未做容量验收。
