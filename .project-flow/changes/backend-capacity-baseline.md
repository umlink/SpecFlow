# 后端容量基线与实际慢查询修复（BE-24）

## 目标与边界

对应 NFR-005 与 architecture §4.4，实际验证列表/count/search、项目统计、工时汇总、迭代重查询、AI 恢复及提醒候选的访问路径。保持现有鉴权、精确 total、稳定分页与普通数据 API 的 2 秒单条重 SQL、5 秒交互事务。初始预算按真实证据校准的特例必须单独记录，不能把成功返回冒充 NFR 延迟达标，也不添加结果缓存表或截断业务集合掩盖失败。

本轮建立一个独立合成租户，300 用户、150 项目、45000 项目成员、20 万任务、100 万工时。密集项目含 4 万任务、20 万工时、4 万迭代范围事件与 4 万状态历史。测试库为 MySQL 8.0.30-cynos，2GiB buffer pool；应用机器 Apple M1、8 logical cores、16GiB RAM。这个单租户读容量实验不能替代规格中的 50 租户、双副本、多用户负载验收。

## 行为与验收

- `test/performance-baseline.integration-spec.ts` 需显式 `KRFLOW_PERF=1`，默认跳过，不给常规集成测试写入百万行。原始样本与 EXPLAIN 保留在 `evidence/performance-baseline.json` 和 `performance-extra-explain.json`。
- `scripts/performance-query-benchmark.mjs` 仅接受已校验的测试库与固定合成租户标识，通过实际编译后的 AppModule/Fastify/认证调用 HTTP，保留 first-observed、逐次状态码、精确响应字节与 warm p95；记录 SQL/helper 编译 SHA，避免把源码更新后的旧 dist 当作新结果。
- 查询分组为 search、aggregates、aggregate-dimensions、iterations。默认每组 20 个 warm 样本，可用 `KRFLOW_PERF_SAMPLES` 缩小诊断次数；少量样本的 p95 只是观察值。
- 原始 seed/测量与主任务全套集成测试同时使用同一个测试库；之后迭代复测也与独立租户的附件/评论回归重叠。未控制冷缓存或数据库并发，因此不将观察延迟声明为隔离环境 SLA。
- 原 baseline 进程进入清理后，为保留优化复测数据停止了本任务的 worker；因此原测试进程并未成功完成，不能把已写出的测量 JSON 叫作整项测试通过。`scripts/performance-fixture.mjs restore` 在验证仅有本租户合成数据后恢复了缺失的 580000 行，精确总数重新达到 1000000。优化结束后只用该脚本的 guarded cleanup 清理本租户，禁止 reset/drop。

## 契约与数据影响

无新增业务 API 或响应字段。只增加显式执行的容量测试与受保护的合成数据检查/清理脚本。索引变更由主任务依据实际执行计划统一建立历史迁移，不能改写已执行迁移。

实际访问路径证据：

- 任务列表使用 `idx_tasks_project_updated`，状态过滤 count 可用 `idx_tasks_project_status`，全文检索使用 `ft_task_text`。单字/纯符号 LIKE 在非覆盖回表上仍有实际成本，精确 total 不允许以近似数替代。
- 工时原 `time_entries_project_id_fkey` 对密集项目实际回表 20 万行，EXPLAIN ANALYZE 聚合约 1713ms；日期索引强制路径约 1968ms，未采用。新增覆盖索引 `idx_te_project_task_hours(tenant_id,project_id,task_id,work_date,hours,created_at)` 的实测聚合约 579ms，避免 20 万次非覆盖回表。自动规划器仍可能选旧 FK，所以业务范围明确的聚合按实测使用覆盖索引。见 `performance-time-aggregate-analyze.json`、`performance-time-cover-analyze.json`。
- 迭代事件前驱已有 `idx_scope_task` 与 `uk_tsh_task_version`，实际每次探测约单任务少量行；没有添加推测性的 scope 组合索引。旧燃尽图的多次关联探测与窗口方案排序均在容量下超时，保留失败证据供继续优化。
- AI 恢复候选使用 `idx_ai_req_recovery`；提醒任务候选使用 `idx_tasks_project_due`。这些只是实际 EXPLAIN，不能据此宣称 AI/提醒混合负载吞吐已验收。

## 最小任务

1. 建立独立可清理容量 fixture、记录真实访问路径与原失败。
2. 按实际回表/聚合/排序证据修复慢查询，由所属模块运行业务正确性回归。
3. 使用相同保留 fixture、最新 build 与 SQL/helper SHA 复测；实际失败继续作为必须处理项。
4. 优化结束执行 guarded cleanup 并核对残留；Docker 双副本、真实七牛与模型网关联调另行验收。

## 验证结果

原始观察（包含 first-observed 的 10 次样本）：任务列表 p95 990ms，状态过滤 365ms，全文搜索 677ms，单字搜索 3502ms；项目 dashboard 与工时汇总均 10/10 HTTP 504。原始迭代 detail/preview/burndown 各 3/3 HTTP 504。不能判定 NFR-005 通过。

2026-10-29 binary UUID/序号打包窗口与单行 JSON 摘要早期版本复测（5 warm，历史观察摘要）：

| 接口          | warm 状态码                             | 观察 p95 |
| ------------- | --------------------------------------- | -------- |
| detail        | 5/5 200                                 | 1626ms   |
| close-preview | 1/5 200，4/5 503 DEPENDENCY_UNAVAILABLE | 7291ms   |
| burndown      | 5/5 504 QUERY_TIMEOUT                   | 3476ms   |

上述早期失败当时仍需修复 preview 事务及 burndown 查询，后续修复和预算校准另列如下。聚合、搜索由其所属开发任务维护 `performance-recheck-aggregates.json`、`performance-recheck-aggregate-dimensions.json` 与 `search-performance-after-narrow.json`，收尾以最终编译版本结果为准。

后续专用诊断脚本 `performance-preview-profile.mjs` 使用真实 Prisma query-event（仅记录分类/耗时，不记录 SQL/参数）与等价 5 秒事务配置；`performance-iteration-diagnostics.mjs` 对应用同投影作独立查询及 CPU 采样，并执行只读 5 秒 EXPLAIN ANALYZE 诊断，业务仍为 2 秒预算：

- 单行 JSON 摘要约 5.59MB，独立实际 SQL 两次 5949/5393ms，完整 context 6702/5688ms。累计 CPU 采样主要为 idle 11.8 秒，canonical 103ms、GC 75ms、Zod 59ms；不能将其归因于业务哈希。见 `performance-preview-standalone.json`、`performance-preview-json-profile.json`。
- 撤销 JSON 改两条集合查询后，完整 HTTP 3/3 504；第一条 4 万任务 metadata 已分别耗时 2205/2075/2282ms 并触发原 2 秒保护，尚未执行 hours 集合查询。见 `performance-preview-profile.json`。
- metadata 自动 FK 与强制现有 project/iteration 索引的 EXPLAIN ANALYZE 分别 271/266ms，真实返回 4 万行分别 3096/3030ms（只读 5 秒诊断）。新增索引不能解决这个结果传输瓶颈。见 `performance-preview-metadata-plan.json`。
- 再测真实 metadata 2653/3530ms 时进程 CPU 仅 176/180ms，进一步排除 Rust 引擎计算为主因。当前远端数据库结果传输等待占主导；不能从 JS profiler 的 idle 单独推断整个进程没有 CPU 开销，故补了这一独立证据。见 `performance-preview-engine-cpu.json`。
- 现有索引下普通 keyset 窄行页 2000/4000/8000 条读完 4 万行分别 3764/4137/2857ms，单条均未超 2 秒，但总预算仍需结合 hours/授权实测。JSON 页 4000/8000 条反而需 4893/4527ms，未采用。见 `performance-preview-pages.json` 与 `performance-preview-json-pages.json`。这些探索不改变业务源码，也没有将分页成功误报为整接口通过。
- packed 燃尽图主查询 ANALYZE 完成约 2458ms：event stream 物化 1185ms、ROW_NUMBER 物化 1568ms、MAX 物化 1965ms、LAG 物化 2350ms；missing-check 1057ms。仍超原单条 2 秒预算，未声称已证明磁盘 spill。见 `performance-packed-burndown-analyze.json`。

### 最终迭代候选及预算校准

普通 metadata 采用每页 8000 行、现有 project/iteration 组合索引、id keyset，同一 RR 读视图读取全部集合，没有截断或分批提交；工时单次覆盖索引聚合再按任务 Map 合并。预览只验实时读取/管理资格与归档状态，不持业务写资格保护锁，也不锁迭代行。关闭命令继续按原规则持排他锁与原子提交。

| 用例                     | 实际候选预算                               | 校准依据                                                                            |
| ------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------- |
| 普通数据 API             | 重 SQL 2s、事务 5s                         | 保留原初始值                                                                        |
| preview 全量快照批量读取 | 同 RR 事务 10s；metadata/hours 各条 SQL 2s | 4 万行公网传输数秒，按 architecture §4.4 已有批量事务候选值；有界集合，无逐任务 SQL |
| close 原子批量命令       | 同事务 30s                                 | 10s 已实测完整回滚，有限全量快照/集合写入校准；其他批量命令仍 10s                   |
| burn 事件窗口重建        | 主 SQL 3s、missing-check 2s、读事务 5s     | 8 万事件窄窗口 ANALYZE 实测约 2.45s；只校准此主 SQL，无普遍放宽                     |

最新 build 后 3 warm 观察全部 HTTP 200：detail p95 1430ms，preview 6230ms，burn 3771ms；first-observed、逐次结果及编译 SHA 见 `performance-recheck-iterations.json`。这证明当前候选可在对应保护预算内完成，不能判定 NFR-005 延迟目标或并发负载达标。

真实 4 万任务 POST close 在其他容量读取结束后执行：`KRFLOW_PERF_CLOSE=1 node --env-file=.env.test scripts/performance-iteration-close.mjs`。脚本限定保留的合成租户，核对完整快照条目、4 万任务冻结/版本/归属、范围事件/审计/幂等数；失败比较全部前后指纹确认回滚并返回非零。

- 实际单次 POST 结果：HTTP 503 DEPENDENCY_UNAVAILABLE、11049ms，事务触发 10 秒保护；前置 preview 4977ms。脚本 exit=1，未通过关闭 gate，历史证据独立保留为 `performance-iteration-close-10s-failed.json`（含 query/execution/service 编译 SHA），后续成功不会覆盖此失败。
- 前后完全一致：迭代 active/version=0，40000 个任务版本合计 0、冻结数 0、仍归属该迭代 40000、执行态 24000；快照 0、快照任务条目 0、范围事件 40000、关闭审计 0、关闭幂等 0。`rollbackVerified=true`，没有部分快照或部分结转。
- SQL event：metadata 五页 507/495/541/386/330ms，末空页 24ms；hours 1585ms；missing-check 1065ms；burn 2503ms；取 closeSeq 38ms。随后大快照 INSERT 没有完成 event，最终 rollback 915ms，已完成 SQL 合计 8902ms。需要进一步减少大快照经公网返回 Node 后再次上传数据库的成本，不能把读接口 200 等同于关闭验收。
- 此前两次脚本在 preflight 只读指纹时遇 P1017，没有发 POST，均未改变业务数据。最终诊断 client 使用单连接；仅前/后只读指纹允许 P1017 后重连一次，POST 不自动重试。这些连接诊断不计作业务关闭失败或成功。

主任务据此选择最小校准：仅 close 全量快照原子批量命令候选调整至 30 秒，普通写 5 秒、其他批量命令 10 秒不变。理由是已确认有限的 4 万条快照/集合写入及公网传输成本，现有实现没有逐任务 SQL；不引入新的数据库快照架构，也不把预算调整视作延迟目标达标。脚本从实际编译后的 close 方法读取显式 timeout，记录真实值和编译 SHA，不写死声明预算。30 秒版本真实验证如下。

### 最终关闭验证与清理

- 30 秒首轮成功：真实 POST 200、23203ms，完整 40000 条快照/冻结/版本与 24000 条结转校验通过。随后发现 Prisma create 默认回读整个约 6MB 快照，INSERT 3631ms 后多了一次 SELECT 4953ms，但实现未使用返回值。历史证据保存为 `performance-iteration-close-before-snapshot-select.json`。
- 最小修正：snapshot create 只 select id；已完成燃尽图只从 SQL 提取 burndown JSON，避免读取完整快照；全量 closes/1 读取显式 10 秒批量读与重查询准入。
- 为重测相同 4 万任务，`rewind-close` 只接受原成功证据、精确合成租户标识、completed v1、40000 个 version1/已冻结任务、唯一 40000 条目快照、64000 个 scope 中 24000 个与该 snapshotId 绑定的 carried 事件及唯一对应 audit/key。单个受保护事务仅恢复自身 fixture；不改原 40000 scope、状态历史或百万工时，也不 reset/drop 数据库。
- 最终最新 build 单次 POST 200、17120ms，`atomicVerified=true`：任务版本合计 40000、冻结 40000、归属从 40000 降至终态 16000，scope 40000→64000；snapshot 1/任务条目 40000、audit 1、idempotency 1、迭代 completed v1。snapshot INSERT 2029ms、回读 SELECT 36ms，具体冗余已消除。
- 后续真实 HTTP 均通过：closes 列表 302ms、total=1；closes/1 3120ms、6022921 bytes、40000 个任务及快照 taskCount=40000/remainingCount=24000；completed burndown 318ms、394 点、最后剩余 24000、historyInsufficient=false。`followUpsVerified=true`，脚本 exit=0，见 `performance-iteration-close.json`。
- 主任务明确通知清理后，guarded cleanup 完成，独立复核 33 项残留计数全 0，含准确捕获的原 300 个用户及其 refresh、项目/成员/任务/百万工时/范围与状态事件/快照/AI/附件/通知/审计/幂等，以及 payload 关联本 tenant 的 jobs。`performance-fixture-cleanup.json` 的 `allZero=true`；baseline 与 status 均记录 `verifiedAllZero=true`。

容量 fixture 已最终清理，状态见 `performance-fixture-status.json`。真实 Docker 双副本、50 租户并发、冷缓存、七牛/模型网关联调未执行。上述结果是单次/小样本实测，不能据此宣称全部 NFR-005 达标。基准脚本定向 ESLint、全局 typecheck 与最新 build 已通过。

上述容量样本记录的是当时编译 SHA。之后仅为收敛已确认存在的测试库间隙锁死锁风险，将同一纯DB有限重试函数用于任务/需求/迭代写入口，业务SQL、事务预算和无冲突执行路径不变；并增加白名单冲突日志。没有重新生成百万行复测这次包装变化，最新功能/冲突回归及源码指纹见 `backend-final-validation.json`，不将旧编译SHA写成最终源SHA。
