# 全接口性能审查与优化方案（2026-11-09）

## 目标、基准与结论

本轮按用户要求只做一次完整审查、形成方案并提交推送；不实施业务代码、SQL、索引、配置或数据库变更。关联 REQ-003/004/005/008/009/010/013/014/015/016/017，AC-075/080/092/097/099/104/105，NFR-005/006/007/013，以及 B-01/B-05/B-09/B-10。保持精确统计、实时资格、状态表、原子提交和文件安全。

源码基准为 `41535d7ded27b8f51c84665bea316aa61e01c59c`，分支 `dev-performance`。当前 OpenAPI 为 **192 paths / 232 operations**；逐项对应 **36 个 Controller 文件**，另核对 `/api/mcp` 的 **27 个工具**及后台执行链。旧交付入口中的 173/213 是历史快照，本轮不改写历史记录。每一个 REST 操作的路径、Controller、Service 入口、处置与源码 SHA-256 见[审查清单](../evidence/api-performance-review-20261109.json)，本文附录提供可直接阅读的逐接口清单。

结论：有明确优化空间，优先处理搜索、项目统计/工时、测试结果筛选、开发者上下文和 AI 多文件读取。主要成本来自扫描及回表、重复计算、数据库往返和外部 I/O；把所有 `await` 改成 `Promise.all` 不能解决这些问题。无需首先引入 Redis、独立搜索服务、消息中间件、CQRS、通用仓储或微服务。

证据分为三类：**S：本轮当前源码事实**；**E：已有实测记录，本轮仅引用，非重新压测**；**H：候选方案，收益和执行计划尚未实测**。S 能证明执行结构，不能证明生产慢；E 只适用于原夹具、资源和编译版本；全部优化收益仍须实施后验收。

工作区开始时已有容量复测脚本、测试、交付状态、进度及未跟踪证据。本次不把这些既有改动纳入提交；从其 `summary.json` 保留一份有来源摘要和哈希的测量快照在本轮 JSON 中，避免依赖远端不存在的未提交文件。旧记录基准为 `81e3147`，不能写成本轮 HEAD 的重新测量。

### 优先级

| 顺序       | 建议                                                                   | 依据与预期收益                                     | 风险/成本                  |
| ---------- | ---------------------------------------------------------------------- | -------------------------------------------------- | -------------------------- |
| 第一批     | Q02 搜索；Q03 概览；Q04 工时                                           | 已有 E 显示部分路径超出延迟目标；减少主要扫描/回表 | 中；搜索无低成本必达保证   |
| 第二批     | Q15 测试结果；Q07 开发者上下文；Q08 AI 资料                            | S 显示相关子查询、多次事务与不一致的文件并发策略   | 中；需源版本和撤权竞争验证 |
| 第三批     | Q01 认证往返；Q05 列表；Q06 工作台；Q09 周报；Q10 批量确认             | 高频公共成本、重复查询与计算                       | 低到中，按实际调用热度排序 |
| 随对应切片 | Q11 迭代；Q12 锁；Q13 导出；Q14 通知；Q16 预算；Q17 后台；Q18 资料目录 | 改善尾延迟和资源竞争；部分现状已合理               | 不独立扩建基础设施         |

## 已有测量及解释边界

既有 2026-11-09 复测：MySQL **8.0.30-cynos**、2GiB buffer pool、单合成租户，300 用户/150 项目/20 万任务/100 万工时，密集项目 4 万任务/20 万工时；每路径 20 个 warm HTTP 样本，串行执行，真实 Fastify/鉴权/Prisma/MySQL。下表数值取整数用于排序，完整值、首次观测和来源哈希保存在本轮 JSON。

| 场景                             | warm p95            | 目标    | 解释                                     |
| -------------------------------- | ------------------- | ------- | ---------------------------------------- |
| 任务列表 / 状态过滤              | 502 / 279ms         | <800ms  | 该夹具 warm 观察满足，不能外推所有筛选   |
| 全文 / 单字 / 符号搜索           | 419 / 1986 / 1867ms | <1000ms | 单字首次约2258ms且504，失败样本必须保留  |
| 项目概览                         | 1817ms              | <1500ms | 仍为优先热点                             |
| 工时汇总 / 单成员筛选 / 成员分组 | 1330 / 219 / 1558ms | <1500ms | 分组略超目标；其余仍需关注资源与历史增长 |

已有直接 SQL 对照各4次，不能与 HTTP p95 混比：搜索 PRIMARY 扫描约448/422ms，原查询约1594/1585ms，但该路径扫描其他租户；租户编码索引路径约1473/1440ms，改善有限。成员集合单次聚合约328/345ms，原约306/317ms，**不推荐重复采用已测变慢的改写**。PRIMARY 仍可在 WHERE 下保持结果授权，问题是跨租户扫描的资源放大，不能把更快误称为可扩展方案，也不能把物理扫描本身说成已发生数据泄露。

已有[迭代容量记录](backend-capacity-baseline.md)显示4万任务关闭最终一次约17.12秒，完整快照约6MB；这是历史单次验证，不是普通 API 可接受延迟，也不是本轮重新测得。当前预算保留其专用30秒上限，先优化成本，不继续普遍加超时。

未执行生产 MySQL8.4、冷缓存控制、多副本/多租户持续混合负载、真实模型或七牛验收；本轮没有制造容量数据、访问数据库或重跑全量测试。

## 一致性、安全与并发决策

1. 读请求：列表/count/统计在同一短 RR 读视图中使用完全相同的租户、项目、对象、筛选条件；`total` 不含分页 cursor。拆为独立事务并行会得到不同快照，不能用这种方式加速要求一致的字段。`statsAsOf` 时间戳本身不能使多个查询获得同一读视图。
2. 写请求：保留账户/会话或PAT/组织/成员/项目当前资格保护、归档判断、固定锁序、对象版本、条件写、幂等和审计；修改父级不变量时仍按现有规则直接排他锁。事务内不得等待七牛或模型。`protect:false`、旧 JWT、跨请求权限缓存、绕过授权布尔参数均不能成为提速手段。
3. Prisma6 交互事务共用一个连接，内部 `Promise.all` 的 SQL 仍串行。提速手段为集合SQL、共享已验证上下文、窄投影和少往返。事务外独立 I/O 才考虑有上限的并发；连接预算和实际在途工作必须一起计数。[Prisma6 事务说明](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions)
4. 可并发的多文件读取须固定输入顺序，逐文件绑定 attachmentId/contentRevision/哈希，结束后及最终写事务内重验；任一失败取消并等待其他真实 I/O 收束，不返回部分成功、不提前释放名额。
5. 既有业务必须原子出现的状态、归属、工时日累计、快照、审计、必要通知及幂等结果保持同步事务提交。可延期的是物理文件清理、过期数据清理、可观测性发送等。若将通知投递改成异步，应另立产品行为变更：业务事务写持久化事件，工作者按事件唯一键幂等投递、重验当前资格与来源；现阶段收益未证实，首选保持当前同步批量插入。
6. 不默认使用只读副本承担读后写、权限或精确结果/count；副本延迟会破坏即时撤权和写后可见。业务缓存、统计汇总表必须有同步维护及失效方案才可进入后续设计，本轮不作为默认方案。[MySQL 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)

## 逐类优化方案

### Q01 高频认证及资格查询（P2，S/H）

源码：[AuthService](../../server/src/modules/identity/auth.service.ts)、[AccessService](../../server/src/modules/access/access.service.ts)、[DeveloperTokensService](../../server/src/modules/developer-access/developer-tokens.service.ts)、[DeveloperSessionService](../../server/src/modules/developer-access/developer-session.service.ts)。普通 `authenticate` 串行取整行 user 与 session；之后业务层重验，tenant路径仍有多次往返，PAT还重复查询父令牌。项目只读资格已是单条 JOIN/EXISTS，不再重复提“从6条合并”的历史问题。

建议：认证入口窄投影，仅取真实认证字段；用一条受签名claims限定的用户+有效会话查询替代两次独立往返；非保护性 tenant 读取复用现有项目只读资格的合并思路。写事务内当前读与锁保留，不能复用事务外认证结果。PAT认证只读取所需字段，不为鉴权载入 tokenValue 等敏感列。`lastUsedAt` 每次PAT认证都UPDATE，MCP响应前又认证一次；可在相同实时校验后改为带时间条件的UPDATE（例如一分钟采样，需注明展示精度），减少重复写与热点，不能以采样跳过撤销检查。

验收：成功、过期、撤销、改密tokenVersion变化、停组织/成员、跨租户均不变；统计SQL次数、网络耗时与并发认证尾延迟。预计减少常数往返/写锁，未测百分比。注册/登录/改密/恢复的Argon2开销属于安全成本，已有hash并发名额和事务外计算，不降低强度；邀请/刷新/令牌兑换的消费与撤销不异步化。

### Q02 全局搜索（P1，S/E/H）

源码：[search](../../server/src/modules/insights/workbench-search.service.ts)、[literalSearchQuery](../../server/src/modules/insights/literal-search-query.ts)。FULLTEXT/业务编码路径分别查询page和count；单字/符号已用匹配CTE共享精确count与page、仅对page补正文，**不能再次把“合并单字count”和“延迟取正文”写成待做项**。`%q%`匹配正文仍需读取大量数据，limit不限制count扫描。

最小方案：缓存实例启动后只读的 `ngram_token_size`（失败不静默猜新值）；完整编码先走唯一索引。FULLTEXT候选使用窄 `matches(id,type,projectId,updatedAt)`，共享匹配集，再补当前页摘要；对比双查询和CTE物化成本，不默认认为一条SQL更快。LIKE路径优先对比**租户范围驱动**、项目集合连接方式、临时表/物化与回表成本；已有PRIMARY全表路径和仅约8%改善的编码索引路径不直接上线。当前 `NO_MERGE` 不代表已经证明只扫描一次，核对真实计划的物化次数、loops、回表和总墙钟耗时。[MySQL CTE优化](https://dev.mysql.com/doc/refman/8.4/en/derived-table-optimization.html)

如果在目标资源下精确任意子串仍不达标，应明确这是扫描下限，不承诺再添B-tree就解决：单独验证MySQL内按租户聚簇的精简搜索投影/候选字符索引加原LIKE复核，评估存储与同步写放大；只有测得收益才引入。必须同业务事务维护/删除，完整回填核对，不以异步索引提供未经说明的旧内容或漏计。切ngram为1须重建索引并重新验证短词、停用词和符号语义，不能替代任意符号LIKE，也不作为第一步；不擅自限制最短输入或返回近似total。[MySQL ngram](https://dev.mysql.com/doc/refman/8.4/en/fulltext-search-ngram.html)

验收：全文、单字、符号、转义字符、热门词、无结果、空页、跨类型同时间/ID排序；逐项对齐完整有序结果和total；存在其他大租户时检查扫描增长。目标p95<1s，不放宽2s SQL预算或截断匹配集。

### Q03 项目概览与规则风险（P1，S/E/H）

源码：[InsightsService](../../server/src/modules/insights/insights.service.ts)、[project-time-facts](../../server/src/modules/timesheets/project-time-facts.ts)。当前概览已经共享 `project_hours/task_summary/load_facts/risk_candidates`，用覆盖索引、先聚合再补风险标题。仍有工时物化后逐任务回表、风险分支额外扫描。已有计划记录工时20万行聚合约745ms、物化约953ms、之后4万次task主键回表；root节点少量耗时不能代表整个CTE。

候选：把作用域内task元数据压成请求内窄集合，仅含id/status/assignee/dueDate/estimate，和 `project_hours` 一次关联，供时间分类、超时风险复用；或者对 `project_hours` 的分组taskId先批量连接分类，再独立聚合状态分布。比较现有覆盖扫描+主键连接与候选窄集合物化，避免为了共享把4万行JSON全部传回Node。单类风险查询可按风险类型裁剪无关分支，但当前响应还要求所有分类counts，不能只查选中类型而少算其他分类。最近更新的两分支已先各LIMIT10，不再重复改。

验收：零工时、有工时无估算、已取消、非任务投入、负载未分配、无任务需求、归档项目、风险count/preview与分页一致。Q04累积与区间口径必须保持，目标dashboard<1.5s。此处任何共享CTE/去FORCE INDEX均是H，不是已证实加速。

### Q04 项目工时汇总、成员分组与个人工时（P1/P2，S/E/H）

源码：[TimesheetsService.summary/referenceMembers/myTimeRows](../../server/src/modules/timesheets/timesheets.service.ts)、[projectTimeFactsSql](../../server/src/modules/timesheets/project-time-facts.ts)。`project_hours`为整个任务累计，同时CASE计算区间投入；只按日期过滤会使累计和偏差变错。指定user的 `member_hours` 也用于确定该成员历史参与过的任务，不得直接缩为当前周。referenceMembers含成员在籍区间及区间有投入的人，成员分组还独立获取用户集合/总数/页内金额。

候选：区分“整个任务累计”与“区间投入”两份窄聚合，复用已限定的任务集合与页内成员集合。保留历史参与选择语义；`member_hours`的历史任务资格与区间金额可以独立计算后连接，不能丢失历史参与但区间0投入的任务。成员分组候选按 `(project,user,date)` 范围聚合当前页，不重复遍历全部任务；reference分母单独复用，不把成员平均值改成只按当前在籍或仅有工时成员。已有集合合并方案变慢，除非计划/数据分布变化，不再采用。

my-time已拆policy/summary/rows且最多7天，保留旧aggregate兼容。rows对同一周做group/page、group count、cells三次聚合，可评估先共享 `(projectId,taskId,workDate)` 窄聚合再生成page/count/cells；避免每行遍历所有cells与反复find，建Map即可。旧my-time不额外调用两个新接口导致重复鉴权或混合快照。工时增改删仅涉及少量task/daily行，固定顺序锁和精确十进制日上限保持，不能并行更新日累计。

验收：普通成员不可按他人/成员维度查询；负责人维度合法；离开成员、跨项目/日修改、取消任务、非任务工时、0.5步长、自定义上限、归档、区间0投入历史参与、空页total均等价。收益以扫描/回表/CPU及HTTP实测判断。

### Q05 普通列表、历史、审计及索引选择（P2，S/H）

源码：[TasksService](../../server/src/modules/tasks/tasks.service.ts)、[RequirementsService](../../server/src/modules/requirements/requirements.service.ts)、[DefectsService](../../server/src/modules/defects/defects.service.ts)、[CommentsService](../../server/src/modules/comments/comments.service.ts)、[AuditService](../../server/src/modules/audit/audit.service.ts)、[schema索引](../../server/prisma/schema.prisma)。已有摘要select、有界游标、同读视图count、批量查姓名/附件/标签，不将其误报为逐行N+1。单对象详情按需读正文，普通单次编辑保持同步。

候选：只有SQL跟踪证实高频筛选排序/精确count慢，才试一项针对索引；count用窄覆盖索引，page先找ID再补关系，明确Prisma关联查询实际SQL数量，不能假设一个include等于一个JOIN或每行一个查询。任务priority专用count已有测得的FORCE INDEX，仅限定该场景，不扩大到组合筛选。多个count/page可共享匹配ID CTE，但物化可能比现状更慢；保留空页仍返回total，不用单纯窗口COUNT漏掉空页。

列表 `q/keyword contains` 与全局搜索语义不同；不自动换全文分词或前缀匹配。审计有保留周期但仍可增长，姓名和对象作用域已批量查询；仅在action/actor组合计划不佳时补对应索引，保留平台 `tenant_id IS NULL`、组织权限与脱敏。

### Q06 工作台、本人任务与最近更新（P2，S/H）

源码：[WorkbenchSearchService](../../server/src/modules/insights/workbench-search.service.ts)、[DeveloperDefectsService.listMine](../../server/src/modules/developer-access/developer-defects.service.ts)。工作台已有overview/requirements/defects/recent和两个recent子接口；旧aggregate仍一次串行执行多份查询。按group窗口ROW_NUMBER/COUNT虽只返回每组5条，仍处理全部候选；旧recent/recent aggregate的UNION先合并所有候选再排序LIMIT10。

候选：旧recent两分支分别保留完整权限谓词并各ORDER/LIMIT10，外层再取10，最多合并20行；当前拆分recent接口保持。分组预览评估把精确分组count与组内有界top-N分开，避免全部候选排序；一旦合并为同响应仍在同RR视图。本人任务跨多个status排序评估按status小页UNION再归并及独立精确count；缺陷本人集合最多150项目，现有IN列表不是无界，先实测，不为此新建映射框架。新页面按需请求独立区块并发；独立区块各自声明时间，不能声称页面所有指标同一瞬间。

### Q07 开发者REST/MCP组合上下文（P1/P2，S/H）

源码：[DeveloperContextService.requirement/task](../../server/src/modules/developer-access/developer-context.service.ts)、[DeveloperRestController.read](../../server/src/modules/developer-access/developer-rest.controller.ts)、[McpController](../../server/src/modules/developer-access/mcp.controller.ts)。requirement目前依次取需求、PRD目录、prototype目录、可选文件、可选任务、迭代；每个目录又独立事务查完整节点/附件。`includeRelatedTasks:false`已支持，不作为新增方案。源码明确为了200ms事务准入预算而串行，不能直接全部Promise.all。

优先合并单个use-case的数据库元数据读取：同一短事务内一次scope/parent、一次资源+附件元数据、可选任务页和迭代，不做嵌套事务；文件下载在事务外；返回前用新的实时查询重验资格/资源版本。仅在连接池有余量且无需同读视图时，允许最多2个独立事务并发。REST令牌级响应后目前调用tenantContext重算姓名、令牌详情、项目count来验证权限，应换成最小实时资格验证；MCP保留响应前父PAT/项目重验。

验收：带/不带关联任务、有/无需求的任务、已完成需求、关闭迭代历史归属、1MiB响应限额、云读取中撤权/替换资料、失权不泄露旧正文。预期减少重复事务/往返和响应体；不承诺整请求已加速到某个毫秒数。

### Q08 AI/测试基线的资料读取、首字延迟和重放（P1/P2，S/H）

源码：[BreakdownContextService.build](../../server/src/modules/ai/breakdown-context.service.ts)、[RequirementAnalysisService.context](../../server/src/modules/ai/requirement-analysis.service.ts)、[TestingBasisService.confirm](../../server/src/modules/testing/testing-basis.service.ts)、[TestingGenerationService.run](../../server/src/modules/testing/testing-generation.service.ts)、[AiService](../../server/src/modules/ai/ai.service.ts)。拆解和需求分析顺序读取多个云文件；基线确认与用例生成已有整组Promise.all，存在相反的并发放大风险。附件上传/读取已有进程/租户名额，不是无限资源。

方案：统一在这些具体用例使用小上限（起点2，按测量调整）处理独立文件；一次调用一个总截止时间、共享取消信号和总字节上限，维持来源顺序及稳定hash。不在DB事务内并发云调用；不把目录里未选择的PRD或不允许的资料发送给模型。不可变attachment内容可以后续考虑请求内去重，但不跨请求缓存授权或正文。

SSE已存在，区分客户端连接建立、上下文准备、供应商首token与最终提交。SSE不会缩短SQL/模型执行，只改善可见等待。拆解/风险/用例生成在AiService识别重放前已准备较重上下文；可在各feature入口按现有参数绑定规则提前查原key的最小元数据，processing等已知结果快速回查；**不能只比key就回放**，原参数摘要可能包含sourceSnapshot/contextHash，新设计须完整绑定请求身份/参数，仍保留最终唯一键竞争和源版本检查。周报已有提前重放，不重复提。

连接测试是用户主动等待的有界外部请求，保留明确结果；生成/取消/回查接口无需改成无持久化的后台Promise。若未来改202后台生成，须持久化请求、按当前资格调度和明确重启/取消语义，本轮不扩展。

### Q09 周报事实汇总（P2，S/H）

源码：[ReportsService.facts](../../server/src/modules/reports/reports.service.ts)、[report-facts](../../server/src/modules/reports/report-facts.ts)、[AiWeeklyReportsService](../../server/src/modules/ai/ai-weekly-reports.service.ts)。任务/需求分别两次执行相同events/ranked/flags CTE；工时累计与风险超时另有聚合。历史越久，重建“期末状态”的窗口排序越重，最多1000输出不限制窗口的输入行数。旧“done重开漏算”已在当前SQL修复，不列新缺陷。

候选：每种对象一次事实CTE同时返回totals及有界items，采用带rowKind的UNION或totals LEFT JOIN page，处理没有items仍有totals；按实际计划共享task-hour聚合与风险输入。保持“区间内完成/重开”和“期末状态”两个时间含义，不能把所有历史事件WHERE缩成区间内，否则期初/期末状态错误。数据量继续增长才评估状态事实的持久化派生，不提前新增统计表。生成前完整性/超预算拒绝、共享口径隐藏成员工时、统计值不交给AI重算继续保持。

### Q10 多任务/多用例确认与回写（P2，S/H）

源码：[AiBreakdownService.confirm](../../server/src/modules/ai/ai-breakdown.service.ts)、[DeveloperPlanningService](../../server/src/modules/developer-access/developer-planning.service.ts)、[TasksService.createInTransaction](../../server/src/modules/tasks/tasks.service.ts)、[TestingGenerationService.confirm](../../server/src/modules/testing/testing-generation.service.ts)、[TestingRunsService.finishAi](../../server/src/modules/testing/testing-runs.service.ts)。任务每批1–8条，规模有界但逐条公共资格/时区/业务编码/历史/通知有固定往返；测试生成每次add重复COUNT活跃用例，结束AI批次逐item更新（批次最多100项）。

最小方案：任务批次在同事务持有真实write保护后复用限定的已授权scope、已验证源和时区，不向外暴露跳过授权的通用入口；业务编码一次锁住计数器分配连续N个编号，批量写task/history/scope/audit/通知，保留返回顺序及原子回滚。最多8条且无测量瓶颈时先只复用公共查询，不急于整段改原生SQL。测试add在requirement排他锁下读一次activeCount，严格按原selection顺序增减计数，含update恢复active/retire，不能用只算add的简化式改变上限规则。finishAi将已验证remaining按允许状态分组批量更新或CASE更新，全部租约/身份/版本CAS不变。

预期公共SQL从随N重复变为常数，独立对象写仍可能O(N)；不能把事务内Promise.all宣称并发。验收第N项失败全部回滚、同key原参返回原结果、异参409、重复名称/来源变化/失权拒绝，不能以重试绕过版本冲突。

### Q11 迭代明细、预览、关闭与燃尽（P2，S/E/H）

源码：[iteration-queries](../../server/src/modules/iterations/iteration-queries.ts)、[IterationExecutionService](../../server/src/modules/iterations/iteration-execution.service.ts)、[IterationsService](../../server/src/modules/iterations/iterations.service.ts)。列表已批量分组count及取最新关闭计数；关闭已集合结转、分8000行同事务读快照、create只select id、完成态燃尽仅投影曲线，均不重复提为未修问题。

候选：关闭预览若契约只用summary/hash，评估只在DB聚合及稳定有序摘要，减少完整任务元数据传输；真正close仍必须完整快照，不得截断/分批提交。当前summaryHash的输入及顺序必须逐字节兼容，不能直接用不确定顺序GROUP_CONCAT（还会受截断限制）替代。工时聚合先以迭代task集合限制，再聚合日期范围，与现有project-hour路径双向对照；当迭代覆盖整个密集项目时可能无收益。燃尽已窗口SQL和范围/状态事实，不换成逐天逐任务查库；旧关闭JSON不可重算覆盖。

关闭/明细需真实记录JSON生成、传输与序列化成本；对6MB快照可评估网关压缩/不可变内容ETag，但每次仍授权、private/no-store策略不被共享缓存绕过，不能为了304跳过权限。不是一般CRUD延迟目标的豁免理由。

### Q12 读锁与批量命令的锁范围（P2，S/H）

源码：[CommentsService.source/list](../../server/src/modules/comments/comments.service.ts)、[RequirementResourcesService.parent](../../server/src/modules/requirements/requirement-resources.service.ts)、[WorkItemCommandsService](../../server/src/modules/work-items/work-item-commands.service.ts)、[WorkspaceService.memberAction](../../server/src/modules/workspace/workspace.service.ts)、[ProjectsService.remove](../../server/src/modules/projects/projects.service.ts)。普通项目读已不默认锁资格链；但评论列表复用写source helper取FOR SHARE，资源parent在write=false仍FOR SHARE，较慢读事务可能阻塞对应内容写。重开/移动/删除等路径还锁整个项目所有iteration；撤权已经是集合锁/更新，非逐对象N+1。

候选：只读source与写保护分开参数化，资格/对象存在/内容在同一RR视图读取；若要求响应瞬间严格撤权，用事务完成后的新实时资格查询，不拿旧RR快照冒充实时。不能误删评论编辑/创建、资源变更及上传最终挂载的保护锁。跨对象命令只在确认project排他锁仍保护父级不变量后，收窄到真正涉及的iteration集合并排序；须遵守 project→iteration→requirement→task，不直接改成先锁task再找iteration。tenant成员停用可评估只锁待清负责人执行态对象；保留当前所有必要安全清空/历史/资格的原子性。低频管理员写即使结构可优化也不抢第一批。

### Q13 Excel导出、文件传输和首字节（P2，S/H）

源码：[ExportsService](../../server/src/modules/exports/exports.service.ts)、[xlsxChunks](../../server/src/modules/exports/xlsx.ts)、[AttachmentsService](../../server/src/modules/attachments/attachments.service.ts)。导出已按id keyset分批并逐批验权，live-batched而非全程单快照；不持有连接等客户端下载。ExcelJS的Workbook仍先收集全部行再writeBuffer后yield，外层Readable不等于边取数边出Excel。5MiB同时限制源单元格和压缩结果，是合理上界但不等于RSS仅5MiB。

优先窄字段、合适batch、测TTFB/RSS/事件循环；不把XLSX ZIP再压缩。若内存/CPU证实影响并发请求，再评估专用worker或stream writer到受限临时文件：**全部生成、校验限额及最终验权后再发送**，取消/失败清理文件，不落入生产共享卷需求。直接向浏览器stream未完成工作簿会改变“超限不提供部分文件”的行为，不采用。批次间不承诺不可变快照，任何后台导出需另定义结果保留和下载时权限，不擅自更改现有契约。

附件上传已有落盘流、类型检测、哈希、事务外云上传及失败补偿；读取已有背压、取消和容量名额，保留。可在文件管线中合并重复本地读/哈希（仅实际跟踪证实后），不跳类型验证、不返回私有签名地址、不给公开CDN。逻辑删除+持久化job物理清理已异步，维持幂等。

### Q14 通知创建、列表和未读数（P2，S/H）

源码：[NotificationsService.emit](../../server/src/modules/notifications/notifications.service.ts)、[NotificationReadsService](../../server/src/modules/notifications/notification-reads.service.ts)。当前接收人/偏好批量读取、createMany去重，非逐接收人INSERT；但每个业务事件重复tenant/project/source/default/preferences检查，批量任务可能重复多次。普通列表分页后每条EXISTS校验当前来源可用性；unreadCount统计本人全部未读占位通知，不能擅自改成仅可见正文的未读数。

候选：同一业务事务内对已锁资格scope、默认配置和接收人集合做批次复用，固定锁序；以Map代替接收人循环中的preferences.find（最多300人，仅随批次改，不单独做性能项目）。列表EXISTS只作用于有界page，先测再改JOIN，不把一条通知乘出多行而破坏分页。组合type/unread的count与时间排序在保留周期大量积累时才试索引。全部已读保持一次受本人作用域限定的updateMany，不能分批返回成功留下部分未读。必要通知仍原子落库；异步化见前述事件持久化条件。

### Q15 测试用例最新结果与执行有效性筛选（P1，S/H）

源码：[testing-case-results](../../server/src/modules/testing/testing-case-results.ts)、[TestingCasesService.list](../../server/src/modules/testing/testing-cases.service.ts)、[TestingRunsService.list/findValidRunPage/countWithValidity](../../server/src/modules/testing/testing-runs.service.ts)。每个case的human/ai相关子查询选最新run，并用NOT EXISTS逐run校验**整个批次**case版本/clarity/state与JSON_TABLE的PRD修订；结果筛选page/count分别再求值。每需求活跃用例200不代表项目用例、退役记录和执行历史天然少，不能豁免。无结果筛选路径已经先取page再补投影，不能写成所有列表都扫描完整项目结果。

最小改写：筛选时先限定tenant/project及基础case条件，集合选每case/channel最新run（严格created_at,id顺序），去重runId；每个候选run的“当前有效”只算一次，再连接items及clarification聚合，page/count共享结果。未使用human/ai/clarification筛选或输出的分支尽量不算无关列；普通列表仅当前页。有效性查询采用仅出现的可选条件代替大量 `param IS NULL OR column=param`，是否产生更好计划需验证；unknown路径保留basis为空语义。索引先核对现有 `idx_test_run_items_case`、`uk_test_run_items(runId,caseId)` 和run时间索引，缺口由计划决定，不盲加相同前缀。

验收：更晚执行失败覆盖旧通过、clarity变化/PRD替换/基线变化/同批其他case变化都使旧结果过期；human/ai contextHash不同时不算结果分歧；分页前过滤、空页total、retired和unknown均等价。不能只检查本case就把整个旧批次标current，不能提前LIMIT再在Node过滤，不能缓存current布尔而忽略源变化。收益有明显结构依据，未测实际p95。

### Q16 查询预算、连接池与尾延迟（P2，S/H）

源码：[PrismaService](../../server/src/infrastructure/database/prisma.service.ts)、[runHeavyQuery](../../server/src/common/utils/query-budget.ts)、[dbTransaction](../../server/src/common/utils/db-transaction.ts)。当前RR事务默认maxWait200ms/timeout5s；重查询进程6/同租户3，上传8/4、读取32/16；AI和jobs另有自身名额。文档初始候选值与当前实现不同，以源码为准。构造器未显式设置池大小，URL可能配置；本轮未读取密钥或实查运行池，不能说生产池一定未配/不足。

方案：按部署副本总和核算连接池、事务并发及后台份额，给登录/普通写保留余量；先测池等待再调整200ms准入，不为得到并发盲目加连接/超时。ORM列表部分没有MAX_EXECUTION_TIME hint，事务timeout不是已证明所有底层SQL及时终止；在测试环境核对锁等待、查询取消、超时后连接复用及映射，必要时为特定重SELECT加可验证的服务器语句预算。MAX_EXECUTION_TIME适用于只读SELECT，不代表UPDATE/INSERT/锁等待也有同样2s预算。[MySQL 语句预算](https://dev.mysql.com/doc/refman/8.4/en/server-system-variables.html#sysvar_max_execution_time)

`dbTransaction`最多三次纯DB执行，保留每次重验；评估有界抖动和整请求剩余预算，不能对供应商调用/幂等冲突/业务版本冲突自动重试。当前准入按进程，不是全副本全局上限；初期按每副本预算×副本数约束数据库，无证据不引入分布式令牌系统。新增内层heavy名额须避免嵌套重复计数造成假429。

### Q17 后台任务对接口资源的影响（P2，S/H）

源码：[JobsService/Scheduler](../../server/src/modules/jobs/jobs.service.ts)、[RemindersService](../../server/src/modules/notifications/reminders.service.ts)、[AI恢复](../../server/src/modules/ai/ai.service.ts)、[会话恢复](../../server/src/modules/ai/requirement-analysis.service.ts)、审计/幂等保留服务。已有MySQL租约、runToken最终CAS、SKIP LOCKED、清理有界批次与单工作者，逻辑删除补偿已持久化；不再新建队列。

当前一个慢云删除可以占住该副本jobs槽位，AI恢复/会话reconcile还有逐请求读取/事务；大量积压时与HTTP争池。先记录pending最老年龄、每类执行时长和HTTP池等待，再对恢复候选批量加载attempt/状态、保持逐请求最终CAS。确有慢任务阻塞提醒时，利用现有claim的types能力给外部I/O和短DB任务分配独立受限槽位或独立worker进程，仍共享数据库租约且保持总预算；不先批量claim导致等待队列/租约过期。失败/取消必须等真实handler结束才释放。通知、audit、job留存删除按现有业务周期和小批次执行，索引若需调整须比较写放大；不删历史业务事实换速度。

### Q18 需求资料目录及版本维护（P2，S/H）

源码：[RequirementResourcesService](../../server/src/modules/requirements/requirement-resources.service.ts)、[resource-tree](../../server/src/modules/requirements/resource-tree.ts)。目录读取先加载该需求所有category节点及附件，再过滤单category；开发者上下文PRD/prototype连读两次。parent还读取正文并取FOR SHARE；改排序逐兄弟节点UPDATE。

方案：目录读取用同需求/category范围和窄select，只取契约所需元数据；需要同时两类时一次返回内部元数据后分类，不改变外部两类接口。保持公共treeVersion/prdVersion及跨类父子校验；目录改排序在原parent版本保护下只更新顺序真正变化的兄弟项，可集合CASE写，不能每项独立提交。文件内容/预览凭证仍在使用时实时校验父需求、资源修订与权限；缓存目录或只校验ticket过期不能替代这些校验。若节点规模本已很小，主要收益是减少组合调用往返，排在低优先级。

## 索引候选与SQL落地次序

本轮**无DDL**。已有索引包含任务priority排序、任务风险覆盖、项目任务工时覆盖、成员日期、测试项目时间等，不建议重复创建。InnoDB二级索引已包含主键，是否显式再放id应按实际排序/覆盖要求确认，不机械加宽所有索引。[MySQL 组合索引](https://dev.mysql.com/doc/refman/8.4/en/multiple-column-indexes.html)

| 查询形态                                    | 现有支撑/缺口候选                                                                        | 实施判定                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| task project+单status+updatedAt             | `project_status`含estimate，不以updatedAt接续；候选 `(tenant,project,status,updated_at)` | 现有状态warm279ms已够，先测热status/深页，非必须新增                      |
| task跨项目assignee+updatedAt                | `assignee_status`未带排序；候选 `(tenant,assignee,status,updated_at)`                    | 多status未必全局有序，比较分支top-N/排序，不承诺免filesort                |
| requirements status/assignee/iteration+排序 | 各过滤索引与project_updated已有                                                          | 根据最热一个组合试验，不穷举交叉索引                                      |
| time区间user分组                            | `project_user_date`、`project_date`、`project_task_hours`已有                            | 比较member-first与date-first，覆盖hours会增加写入成本；不重复已测更慢SQL  |
| notifications unread/type+createdAt         | 当前三个索引分别支撑                                                                     | 仅证明积压+组合筛选慢时考虑 `(tenant,user,read_at,created_at)` 或type变体 |
| 历史/审计/测试最新结果                      | 现有对象时间、租户时间、case时间/run时间索引                                             | 先减少重复历史计算，再按row/loops补项目范围或channel候选                  |

每个候选都用完整SQL/参数比较EXPLAIN ANALYZE的实际rows/loops、临时表/排序/回表、总执行墙钟、读写CPU、I/O及索引尺寸；同时测page与count，不只看EXPLAIN估算cost或CTE root时间。`FORCE INDEX`已有测量理由的保留；换数据分布前不永久推广hint。新增索引用新迁移，生产执行单独授权，不能改历史迁移。[MySQL EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html)

## 分批实施与验收

1. **切片一：Q03/Q04**。先选dashboard或成员分组一个用例，保持原聚合公式与同RR视图，对照同数据完整结果；候选SQL没有胜出就保留原实现。观测SQL执行与HTTP差值，排除公网RTT/响应体混淆。
2. **切片二：Q02**。先小范围查询计划/窄匹配集与启动配置读取；需要搜索投影或索引重建才另写迁移与回填切片。精确子串如果仍达不到目标，报告真实剩余，不用近似结果“达标”。
3. **切片三：Q15及Q07/Q08**。测试结果run去重计算和元数据合并各独立交付；文件并发从2起步，有总预算，保留安全失败路径。
4. **切片四：Q01/Q05/Q06/Q09/Q10及其余**。依据真实频率、SQL数量、连接池等待逐项处理，沿用现有模块和工具，不一次性重写架构。

每个切片必须包含：原结果/候选完整等价对照，实际SQL次数与耗时，受影响成功/拒绝与持久化测试；涉及权限/状态/契约/跨应用按开发规范完整检查。并发至少覆盖源更新、同版本双写、归档/撤权与在途提交、同key重放、超时全部回滚。检验工时按Decimal精确相等、旧快照不变、已取消/历史参与/失权正文不泄露。

性能验收采集p50/p95/p99、错误率和429/503/504，区分first-observed与warm，记录CPU/内存/磁盘、DB缓冲池和查询计划、池等待、事务锁等待、事件循环延迟、响应字节、云请求首字与总时长。负载逐步到多租户且含其他租户大数据、真实并发和后台任务，不外推“50租户各满载已验收”。日志只保留query指纹/计数和耗时，不写SQL绑定值、业务正文、密码、PAT、密钥或签名URL。

## 低收益保留项与已排除的误报

- 健康live/CSRF/当前actor投影无重SQL；ready只有SELECT1。标签最多100、组织/项目成员目标300、租户内项目150，以及固定功能AI设置、月用量少量行，入口逐项列入清单后略过深度SQL优化。
- 账号注册/登录/刷新/改密/恢复、邀请领取、负责人/Owner交接、基础配置和公共教程CRUD保留现有实时校验、锁/消费及审计；不为几条固定SQL设计后台工作流。高频认证公共路径按Q01单独分析。
- 基础需求/任务/缺陷详情、单条状态更新、工时日累计等按主键/小集合处理；无已测慢点时只承接Q01/Q05/Q10/Q12/Q14公共优化，不为每个动作重新设计事务。
- 附件引用已集合锁、批量校验、差异增删、只激活temp且支持同事务已授权scope；旧“100个不变附件重复100次更新”不再成立。撤权已集合锁，旧N+1结论不再成立。
- 任务创建已使用私有authorized入口减少重复鉴权；需要进一步评估的是批量调用及写后responseInTransaction，而非普通创建必定重复三次的旧结论。
- 不添加百分比收益承诺；“保留/略”表示当前结构和规模下不值得优先优化，**不表示已经完成真实接口压测或生产安全验收**。

## 本轮验证与交付范围

本轮完成Controller/OpenAPI逐操作对应、Service入口定位、核心SQL/锁/外部I/O/索引审查和18组建议；指纹为230个非测试源码/契约/schema/package文件。清单中每项标记reviewed或small_bounded，覆盖232个REST和27个MCP工具，无漏项/重复operationId。MCP不计入OpenAPI的232操作；框架Swagger/静态资源不作为独立业务接口，上传/预览原生返回路径已包含。

本轮只验证文档格式、本地链接/标题锚点、JSON结构、清单覆盖、源码指纹和git diff；未跑应用build/typecheck/单测/集成/浏览器或容量重测，因为没有改应用实现。本轮不读取.env/私密凭据，不运行数据库写入或迁移。后续实施验收是方案要求，不写成本轮已经通过。

实际文档检查：232个REST操作与契约逐项相同（175项分析/保留、57项小规模豁免），27个MCP注册无遗漏，339个本地链接及源码行锚点有效，463个入口位置存在，230份文件SHA-256匹配；JSON解析、Prettier及diff空白检查通过。该结果仅证明文档与审查清单的完整性。

共享文档变更：本文、[机器清单](../evidence/api-performance-review-20261109.json)和[文档入口](../README.md)。既有delivery-status-sync/progress及容量复测工作区保留；提交/推送以当前分支Git记录为准，不部署。

## 附录：逐接口处置清单

路径缩写：`T=/api/tenants/{tenantId}`；`P=T/projects/{projectId}`；`D=/api/developer`。占位符名称保留原契约。`略`只用于业务简单/目标规模天然有界场景；`保留`表示审查后维持同步/有界设计；`评估Qxx`对应上文，属于方案而非已实施。除Public外，所有路径还受Q01实时认证约束；重操作受Q16预算约束，表中只列主要优化点。Controller与Service精确文件/行号在JSON；下表链接直接定位Service入口，四个无Service入口定位Controller。

| #   | operationId                           | 方法及路径                                                                               | 主要处置                                 | 源码入口                                                                                          |
| --- | ------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1   | getReadiness                          | `GET /api/health/ready`                                                                  | 略：SELECT1探针                          | [getReadiness](../../server/src/modules/health/health.controller.ts#L20)                          |
| 2   | getLiveness                           | `GET /api/health/live`                                                                   | 略：常量或actor投影                      | [getLiveness](../../server/src/modules/health/health.controller.ts#L42)                           |
| 3   | getCsrfToken                          | `GET /api/auth/csrf`                                                                     | 略：常量或actor投影                      | [csrf](../../server/src/modules/identity/auth.controller.ts#L50)                                  |
| 4   | registerAccount                       | `POST /api/auth/register`                                                                | 保留：安全计算/令牌消费原子提交          | [register](../../server/src/modules/identity/auth.service.ts#L150)                                |
| 5   | loginAccount                          | `POST /api/auth/login`                                                                   | 保留：安全计算/令牌消费原子提交          | [login](../../server/src/modules/identity/auth.service.ts#L179)                                   |
| 6   | refreshSession                        | `POST /api/auth/refresh`                                                                 | 保留：安全计算/令牌消费原子提交          | [refresh](../../server/src/modules/identity/auth.service.ts#L298)                                 |
| 7   | logoutSession                         | `POST /api/auth/logout`                                                                  | 保留：安全计算/令牌消费原子提交          | [logout](../../server/src/modules/identity/auth.service.ts#L340)                                  |
| 8   | changePassword                        | `POST /api/auth/change-password`                                                         | 保留：安全计算/令牌消费原子提交          | [changePassword](../../server/src/modules/identity/auth.service.ts#L360)                          |
| 9   | getCurrentUser                        | `GET /api/me`                                                                            | 略：常量或actor投影                      | [me](../../server/src/modules/identity/me.controller.ts#L19)                                      |
| 10  | listPlatformTenants                   | `GET /api/platform/tenants`                                                              | 略：有界分页与组织目标规模               | [platformList](../../server/src/modules/workspace/workspace.service.ts#L130)                      |
| 11  | createPlatformTenant                  | `POST /api/platform/tenants`                                                             | 略：配置/邀请/交接少量行                 | [createTenant](../../server/src/modules/workspace/workspace.service.ts#L168)                      |
| 12  | disablePlatformTenant                 | `POST /api/platform/tenants/{id}/disable`                                                | 保留：级联失效及配置同事务               | [lifecycle](../../server/src/modules/workspace/workspace.service.ts#L195)                         |
| 13  | enablePlatformTenant                  | `POST /api/platform/tenants/{id}/enable`                                                 | 保留：级联失效及配置同事务               | [lifecycle](../../server/src/modules/workspace/workspace.service.ts#L195)                         |
| 14  | replaceOwnerInvitation                | `POST /api/platform/tenants/{id}/owner-invitations`                                      | 略：配置/邀请/交接少量行                 | [ownerInvitation](../../server/src/modules/workspace/workspace.service.ts#L234)                   |
| 15  | getTenantSettings                     | `GET T/settings`                                                                         | 略：配置/邀请/交接少量行                 | [settings](../../server/src/modules/workspace/workspace.service.ts#L615)                          |
| 16  | updateTenantSettings                  | `PATCH T/settings`                                                                       | 保留：级联失效及配置同事务               | [updateSettings](../../server/src/modules/workspace/workspace.service.ts#L621)                    |
| 17  | listTenantMembers                     | `GET T/members`                                                                          | 略：组织目标300成员                      | [members](../../server/src/modules/workspace/workspace.service.ts#L407)                           |
| 18  | changeTenantMemberRole                | `POST T/members/{userId}/role`                                                           | 略：配置/邀请/交接少量行                 | [memberRole](../../server/src/modules/workspace/workspace.service.ts#L434)                        |
| 19  | disableTenantMember                   | `POST T/members/{userId}/disable`                                                        | 评估Q12/Q16：集合撤权锁与事务成本        | [memberAction](../../server/src/modules/workspace/workspace.service.ts#L471)                      |
| 20  | restoreTenantMember                   | `POST T/members/{userId}/restore`                                                        | 略：配置/邀请/交接少量行                 | [memberAction](../../server/src/modules/workspace/workspace.service.ts#L471)                      |
| 21  | removeTenantMember                    | `POST T/members/{userId}/remove`                                                         | 评估Q12/Q16：集合撤权锁与事务成本        | [memberAction](../../server/src/modules/workspace/workspace.service.ts#L471)                      |
| 22  | transferTenantOwner                   | `POST T/owner-transfer`                                                                  | 略：配置/邀请/交接少量行                 | [transferOwner](../../server/src/modules/workspace/workspace.service.ts#L578)                     |
| 23  | listTenantInvitations                 | `GET T/invitations`                                                                      | 略：有界分页与组织目标规模               | [invitations](../../server/src/modules/workspace/workspace.service.ts#L339)                       |
| 24  | createTenantInvitation                | `POST T/invitations`                                                                     | 略：配置/邀请/交接少量行                 | [createInvitation](../../server/src/modules/workspace/workspace.service.ts#L365)                  |
| 25  | revokeTenantInvitation                | `POST T/invitations/{id}/revoke`                                                         | 略：配置/邀请/交接少量行                 | [invitationAction](../../server/src/modules/workspace/workspace.service.ts#L372)                  |
| 26  | regenerateTenantInvitation            | `POST T/invitations/{id}/regenerate`                                                     | 略：配置/邀请/交接少量行                 | [invitationAction](../../server/src/modules/workspace/workspace.service.ts#L372)                  |
| 27  | listMyTenants                         | `GET /api/me/tenants`                                                                    | 略：有界分页与组织目标规模               | [myTenants](../../server/src/modules/workspace/workspace.service.ts#L664)                         |
| 28  | switchTenant                          | `POST /api/auth/switch-tenant`                                                           | 略：配置/邀请/交接少量行                 | [switchTenant](../../server/src/modules/workspace/workspace.service.ts#L668)                      |
| 29  | inspectInvitation                     | `POST /api/invitations/inspect`                                                          | 略：配置/邀请/交接少量行                 | [inspect](../../server/src/modules/workspace/workspace.service.ts#L250)                           |
| 30  | acceptInvitation                      | `POST /api/invitations/accept`                                                           | 略：配置/邀请/交接少量行                 | [accept](../../server/src/modules/workspace/workspace.service.ts#L272)                            |
| 31  | listNotifications                     | `GET T/notifications`                                                                    | 评估Q14：有界page来源校验与组合索引      | [list](../../server/src/modules/notifications/notification-reads.service.ts#L44)                  |
| 32  | getNotificationUnreadCount            | `GET T/notifications/unread-count`                                                       | 评估Q14：保留占位通知计数口径            | [unreadCount](../../server/src/modules/notifications/notification-reads.service.ts#L116)          |
| 33  | markAllNotificationsRead              | `POST T/notifications/read-all`                                                          | 评估Q14：本人限定集合更新                | [read](../../server/src/modules/notifications/notification-reads.service.ts#L127)                 |
| 34  | markNotificationRead                  | `POST T/notifications/{id}/read`                                                         | 评估Q14：本人限定集合更新                | [read](../../server/src/modules/notifications/notification-reads.service.ts#L127)                 |
| 35  | getNotificationPreferences            | `GET T/notification-preferences`                                                         | 略：固定8类通知偏好                      | [preferences](../../server/src/modules/notifications/notification-reads.service.ts#L165)          |
| 36  | setNotificationPreferences            | `PUT T/notification-preferences`                                                         | 略：固定8类通知偏好                      | [setPreferences](../../server/src/modules/notifications/notification-reads.service.ts#L171)       |
| 37  | uploadAttachment                      | `POST P/attachments`                                                                     | 保留：检测/云上传/补偿顺序               | [upload](../../server/src/modules/attachments/attachments.service.ts#L212)                        |
| 38  | listAttachments                       | `GET P/attachments`                                                                      | 保留：有界列表/引用差异/逻辑删除         | [list](../../server/src/modules/attachments/attachments.service.ts#L388)                          |
| 39  | getAttachmentContent                  | `GET P/attachments/{id}/content`                                                         | 保留：实时授权/流背压                    | [content](../../server/src/modules/attachments/attachments.service.ts#L444)                       |
| 40  | deleteAttachment                      | `DELETE P/attachments/{id}`                                                              | 保留：有界列表/引用差异/逻辑删除         | [delete](../../server/src/modules/attachments/attachments.service.ts#L479)                        |
| 41  | unlinkAttachmentReference             | `DELETE P/attachment-references/{id}`                                                    | 保留：有界列表/引用差异/逻辑删除         | [unlink](../../server/src/modules/attachments/attachments.service.ts#L742)                        |
| 42  | listIterations                        | `GET P/iterations`                                                                       | 评估Q11：已有批量计数保留                | [list](../../server/src/modules/iterations/iterations.service.ts#L145)                            |
| 43  | createIteration                       | `POST P/iterations`                                                                      | 评估Q11：详情统计与写后响应              | [create](../../server/src/modules/iterations/iterations.service.ts#L296)                          |
| 44  | getIterationVelocity                  | `GET P/iterations/velocity`                                                              | 评估Q11：最新快照投影及索引              | [velocity](../../server/src/modules/iterations/iterations.service.ts#L112)                        |
| 45  | getIteration                          | `GET P/iterations/{id}`                                                                  | 评估Q11：详情统计与写后响应              | [get](../../server/src/modules/iterations/iterations.service.ts#L273)                             |
| 46  | updateIteration                       | `PATCH P/iterations/{id}`                                                                | 评估Q11：详情统计与写后响应              | [patch](../../server/src/modules/iterations/iterations.service.ts#L359)                           |
| 47  | deleteIteration                       | `DELETE P/iterations/{id}`                                                               | 评估Q11：详情统计与写后响应              | [remove](../../server/src/modules/iterations/iterations.service.ts#L413)                          |
| 48  | startIteration                        | `POST P/iterations/{id}/start`                                                           | 评估Q11/Q12：父级不变量锁及响应          | [start](../../server/src/modules/iterations/iteration-execution.service.ts#L94)                   |
| 49  | reopenIteration                       | `POST P/iterations/{id}/reopen`                                                          | 评估Q11/Q12：父级不变量锁及响应          | [start](../../server/src/modules/iterations/iteration-execution.service.ts#L94)                   |
| 50  | closeIteration                        | `POST P/iterations/{id}/close`                                                           | 评估Q11/Q12：完整快照与集合结转          | [close](../../server/src/modules/iterations/iteration-execution.service.ts#L168)                  |
| 51  | previewIteration                      | `GET P/iterations/{id}/close-preview`                                                    | 评估Q11/Q12：摘要传输及hash兼容          | [preview](../../server/src/modules/iterations/iteration-execution.service.ts#L148)                |
| 52  | closesIteration                       | `GET P/iterations/{id}/closes`                                                           | 评估Q11/Q12：摘要列表与精确count         | [closes](../../server/src/modules/iterations/iteration-execution.service.ts#L297)                 |
| 53  | closeDetailIteration                  | `GET P/iterations/{id}/closes/{seq}`                                                     | 评估Q11/Q12：完整历史快照传输            | [closeDetail](../../server/src/modules/iterations/iteration-execution.service.ts#L321)            |
| 54  | burndownIteration                     | `GET P/iterations/{id}/burndown`                                                         | 评估Q11/Q12：窗口SQL/完成态曲线投影      | [burndown](../../server/src/modules/iterations/iteration-execution.service.ts#L342)               |
| 55  | listRequirements                      | `GET P/requirements`                                                                     | 评估Q05：摘要/page/count同读视图         | [list](../../server/src/modules/requirements/requirements.service.ts#L105)                        |
| 56  | createRequirement                     | `POST P/requirements`                                                                    | 评估Q05/Q10：复用公共校验/引用差异及通知 | [create](../../server/src/modules/requirements/requirements.service.ts#L225)                      |
| 57  | getRequirement                        | `GET P/requirements/{id}`                                                                | 评估Q05/Q10：主键详情按需正文            | [get](../../server/src/modules/requirements/requirements.service.ts#L193)                         |
| 58  | updateRequirement                     | `PATCH P/requirements/{id}`                                                              | 评估Q05/Q10：复用公共校验/引用差异及通知 | [patch](../../server/src/modules/requirements/requirements.service.ts#L341)                       |
| 59  | deleteRequirement                     | `DELETE P/requirements/{id}`                                                             | 评估Q12/Q10：涉及迭代锁范围/集合联动     | [remove](../../server/src/modules/work-items/work-item-commands.service.ts#L550)                  |
| 60  | getRequirementTaskSummary             | `GET P/requirements/{id}/task-summary`                                                   | 评估Q05：需求范围状态聚合                | [taskSummary](../../server/src/modules/requirements/requirements.service.ts#L204)                 |
| 61  | getRequirementHistory                 | `GET P/requirements/{id}/history`                                                        | 评估Q05：对象历史分页与覆盖              | [history](../../server/src/modules/requirements/requirements.service.ts#L426)                     |
| 62  | listRequirementResources              | `GET P/requirements/{requirementId}/resources`                                           | 评估Q18/Q12：目录分类过滤/重复读取       | [list](../../server/src/modules/requirements/requirement-resources.service.ts#L80)                |
| 63  | createRequirementResource             | `POST P/requirements/{requirementId}/resources`                                          | 评估Q18/Q12：目录版本/排序/挂载原子性    | [create](../../server/src/modules/requirements/requirement-resources.service.ts#L201)             |
| 64  | updateRequirementResource             | `PATCH P/requirements/{requirementId}/resources/{id}`                                    | 评估Q18/Q12：目录版本/排序/挂载原子性    | [patch](../../server/src/modules/requirements/requirement-resources.service.ts#L265)              |
| 65  | deleteRequirementResource             | `DELETE P/requirements/{requirementId}/resources/{id}`                                   | 评估Q18/Q12：目录版本/排序/挂载原子性    | [delete](../../server/src/modules/requirements/requirement-resources.service.ts#L348)             |
| 66  | replaceRequirementResource            | `POST P/requirements/{requirementId}/resources/{id}/replace`                             | 评估Q18/Q12：目录版本/排序/挂载原子性    | [replace](../../server/src/modules/requirements/requirement-resources.service.ts#L306)            |
| 67  | getRequirementResourceMarkdown        | `GET P/requirements/{requirementId}/resources/{id}/markdown`                             | 评估Q08/Q13：云内容及返回前重验          | [text](../../server/src/modules/requirements/requirement-resources.service.ts#L383)               |
| 68  | createRequirementPreviewTicket        | `POST P/requirements/{requirementId}/resources/{id}/preview-tickets`                     | 评估Q18/Q12：一次性凭证/修订/实时授权    | [ticket](../../server/src/modules/requirements/requirement-resources.service.ts#L426)             |
| 69  | uploadRequirementResource             | `POST P/requirements/{requirementId}/resource-uploads`                                   | 保留：检测/云上传/补偿顺序               | [upload](../../server/src/modules/attachments/attachments.service.ts#L212)                        |
| 70  | downloadRequirementResource           | `GET P/requirements/{requirementId}/resources/{id}/download`                             | 评估Q08/Q13：云内容及返回前重验          | [file](../../server/src/modules/requirements/requirement-resources.service.ts#L368)               |
| 71  | renderRequirementPrototype            | `POST /api/requirement-preview/render`                                                   | 评估Q18/Q12：一次性凭证/修订/实时授权    | [parent](../../server/src/modules/requirements/requirement-resources.service.ts#L44)              |
| 72  | listTasks                             | `GET P/tasks`                                                                            | 评估Q05：摘要/page/count同读视图         | [list](../../server/src/modules/tasks/tasks.service.ts#L101)                                      |
| 73  | createTask                            | `POST P/tasks`                                                                           | 评估Q05/Q10：复用公共校验/引用差异及通知 | [create](../../server/src/modules/tasks/tasks.service.ts#L267)                                    |
| 74  | listChildTasks                        | `GET P/tasks/{id}/children`                                                              | 保留：单层子任务最多100                  | [children](../../server/src/modules/tasks/tasks.service.ts#L215)                                  |
| 75  | getTask                               | `GET P/tasks/{id}`                                                                       | 评估Q05/Q10：主键详情按需正文            | [get](../../server/src/modules/tasks/tasks.service.ts#L204)                                       |
| 76  | updateTask                            | `PATCH P/tasks/{id}`                                                                     | 评估Q05/Q10：复用公共校验/引用差异及通知 | [patch](../../server/src/modules/tasks/tasks.service.ts#L490)                                     |
| 77  | deleteTask                            | `DELETE P/tasks/{id}`                                                                    | 评估Q12/Q10：涉及迭代锁范围/集合联动     | [remove](../../server/src/modules/work-items/work-item-commands.service.ts#L550)                  |
| 78  | getTaskHistory                        | `GET P/tasks/{id}/history`                                                               | 评估Q05：对象历史分页与覆盖              | [history](../../server/src/modules/tasks/tasks.service.ts#L665)                                   |
| 79  | transitionRequirement                 | `POST P/requirements/{id}/transition`                                                    | 评估Q12/Q10：状态/审计/通知保持原子      | [requirementState](../../server/src/modules/work-items/work-item-commands.service.ts#L150)        |
| 80  | cancelRequirement                     | `POST P/requirements/{id}/cancel`                                                        | 评估Q12/Q10：状态/审计/通知保持原子      | [requirementState](../../server/src/modules/work-items/work-item-commands.service.ts#L150)        |
| 81  | reopenRequirement                     | `POST P/requirements/{id}/reopen`                                                        | 评估Q12/Q10：涉及迭代锁范围/集合联动     | [requirementState](../../server/src/modules/work-items/work-item-commands.service.ts#L150)        |
| 82  | move_iterationRequirement             | `POST P/requirements/{id}/move-iteration`                                                | 评估Q12/Q10：涉及迭代锁范围/集合联动     | [moveRequirement](../../server/src/modules/work-items/work-item-commands.service.ts#L313)         |
| 83  | transitionTask                        | `POST P/tasks/{id}/transition`                                                           | 评估Q12/Q10：状态/审计/通知保持原子      | [taskState](../../server/src/modules/work-items/work-item-commands.service.ts#L377)               |
| 84  | cancelTask                            | `POST P/tasks/{id}/cancel`                                                               | 评估Q12/Q10：状态/审计/通知保持原子      | [taskState](../../server/src/modules/work-items/work-item-commands.service.ts#L377)               |
| 85  | reopenTask                            | `POST P/tasks/{id}/reopen`                                                               | 评估Q12/Q10：涉及迭代锁范围/集合联动     | [taskState](../../server/src/modules/work-items/work-item-commands.service.ts#L377)               |
| 86  | listComments                          | `GET P/comments`                                                                         | 评估Q05/Q12：来源读锁/批量mentions与附件 | [list](../../server/src/modules/comments/comments.service.ts#L153)                                |
| 87  | createComment                         | `POST P/comments`                                                                        | 评估Q10/Q14：保留正文/引用/提及/通知原子 | [create](../../server/src/modules/comments/comments.service.ts#L249)                              |
| 88  | editComment                           | `PATCH P/comments/{id}`                                                                  | 评估Q10/Q14：保留正文/引用/提及/通知原子 | [patch](../../server/src/modules/comments/comments.service.ts#L376)                               |
| 89  | deleteComment                         | `DELETE P/comments/{id}`                                                                 | 评估Q10/Q14：保留正文/引用/提及/通知原子 | [delete](../../server/src/modules/comments/comments.service.ts#L478)                              |
| 90  | getAiAvailability                     | `GET T/ai/availability`                                                                  | 略：固定能力配置/有界供应商列表          | [availability](../../server/src/modules/ai/ai-settings.service.ts#L535)                           |
| 91  | getAiSettings                         | `GET T/ai/settings`                                                                      | 略：固定能力配置/有界供应商列表          | [getSettings](../../server/src/modules/ai/ai-settings.service.ts#L109)                            |
| 92  | updateAiSettings                      | `PATCH T/ai/settings`                                                                    | 略：固定能力配置/有界供应商列表          | [patchSettings](../../server/src/modules/ai/ai-settings.service.ts#L115)                          |
| 93  | listAiProviders                       | `GET T/ai/providers`                                                                     | 略：固定能力配置/有界供应商列表          | [providers](../../server/src/modules/ai/ai-settings.service.ts#L179)                              |
| 94  | createAiProvider                      | `POST T/ai/providers`                                                                    | 略：固定能力配置/有界供应商列表          | [createProvider](../../server/src/modules/ai/ai-settings.service.ts#L209)                         |
| 95  | updateAiProvider                      | `PATCH T/ai/providers/{providerId}`                                                      | 略：固定能力配置/有界供应商列表          | [patchProvider](../../server/src/modules/ai/ai-settings.service.ts#L267)                          |
| 96  | deleteAiProvider                      | `DELETE T/ai/providers/{providerId}`                                                     | 略：固定能力配置/有界供应商列表          | [deleteProvider](../../server/src/modules/ai/ai-settings.service.ts#L318)                         |
| 97  | testAiConnection                      | `POST T/ai/connection-tests`                                                             | 保留：有界供应商连接测试                 | [connectionTest](../../server/src/modules/ai/ai.service.ts#L728)                                  |
| 98  | getAiFeature                          | `GET T/ai/features/{feature}`                                                            | 略：固定能力配置/有界供应商列表          | [getFeature](../../server/src/modules/ai/ai-settings.service.ts#L362)                             |
| 99  | updateAiFeature                       | `PATCH T/ai/features/{feature}`                                                          | 略：固定能力配置/有界供应商列表          | [patchFeature](../../server/src/modules/ai/ai-settings.service.ts#L373)                           |
| 100 | getAiTemplate                         | `GET T/ai/features/{feature}/template`                                                   | 略：固定能力配置/有界供应商列表          | [template](../../server/src/modules/ai/ai-settings.service.ts#L463)                               |
| 101 | previewAiTemplate                     | `POST T/ai/features/{feature}/preview`                                                   | 略：固定能力配置/有界供应商列表          | [preview](../../server/src/modules/ai/ai-settings.service.ts#L474)                                |
| 102 | getAiUsage                            | `GET T/ai/usage`                                                                         | 略：按月按能力少量聚合行                 | [usage](../../server/src/modules/ai/ai-settings.service.ts#L482)                                  |
| 103 | listRequirementAnalysisConversations  | `GET P/requirements/{requirementId}/analysis-conversations`                              | 评估Q05：个人会话/消息分页与投影         | [list](../../server/src/modules/ai/requirement-analysis.service.ts#L78)                           |
| 104 | createRequirementAnalysisConversation | `POST P/requirements/{requirementId}/analysis-conversations`                             | 保留：请求状态/取消/删除受控提交         | [create](../../server/src/modules/ai/requirement-analysis.service.ts#L94)                         |
| 105 | listRequirementAnalysisMessages       | `GET P/requirements/{requirementId}/analysis-conversations/{cid}/messages`               | 评估Q05：个人会话/消息分页与投影         | [messages](../../server/src/modules/ai/requirement-analysis.service.ts#L126)                      |
| 106 | sendRequirementAnalysisMessage        | `POST P/requirements/{requirementId}/analysis-conversations/{cid}/messages`              | 评估Q08：资料并发/总预算/首字延迟        | [send](../../server/src/modules/ai/requirement-analysis.service.ts#L334)                          |
| 107 | streamRequirementAnalysisMessage      | `POST P/requirements/{requirementId}/analysis-conversations/{cid}/messages/stream`       | 评估Q08：资料并发/总预算/首字延迟        | [stream](../../server/src/modules/ai/requirement-analysis.service.ts#L475)                        |
| 108 | getRequirementAnalysisRequest         | `GET P/requirements/{requirementId}/analysis-conversations/{cid}/requests/{rid}`         | 保留：请求状态/取消/删除受控提交         | [request](../../server/src/modules/ai/requirement-analysis.service.ts#L169)                       |
| 109 | cancelRequirementAnalysisRequest      | `POST P/requirements/{requirementId}/analysis-conversations/{cid}/requests/{rid}/cancel` | 保留：请求状态/取消/删除受控提交         | [cancel](../../server/src/modules/ai/requirement-analysis.service.ts#L497)                        |
| 110 | deleteRequirementAnalysisConversation | `DELETE P/requirements/{requirementId}/analysis-conversations/{cid}`                     | 保留：请求状态/取消/删除受控提交         | [delete](../../server/src/modules/ai/requirement-analysis.service.ts#L526)                        |
| 111 | generateRequirementBreakdown          | `POST P/requirements/{requirementId}/breakdown-requests`                                 | 评估Q08：多资料上下文与提前重放          | [generate](../../server/src/modules/ai/ai-breakdown.service.ts#L70)                               |
| 112 | streamRequirementBreakdown            | `POST P/requirements/{requirementId}/breakdown-requests/stream`                          | 评估Q08：多资料上下文与提前重放          | [stream](../../server/src/modules/ai/ai-breakdown.service.ts#L150)                                |
| 113 | getRequirementBreakdownRequest        | `GET P/requirements/{requirementId}/breakdown-requests/by-key/{key}`                     | 保留：请求回查/取消版本保护              | [request](../../server/src/modules/ai/ai-breakdown.service.ts#L171)                               |
| 114 | cancelRequirementBreakdownRequest     | `POST P/requirements/{requirementId}/breakdown-requests/{requestId}/cancel`              | 保留：请求回查/取消版本保护              | [cancel](../../server/src/modules/ai/ai-breakdown.service.ts#L198)                                |
| 115 | confirmRequirementBreakdown           | `POST P/requirements/{requirementId}/confirm-breakdown`                                  | 评估Q10：1–8任务共享校验和批量写         | [confirm](../../server/src/modules/ai/ai-breakdown.service.ts#L225)                               |
| 116 | generateWeeklyReport                  | `POST P/weekly-report-requests`                                                          | 评估Q09/Q08：事实聚合/已有提前重放       | [generate](../../server/src/modules/ai/ai-weekly-reports.service.ts#L52)                          |
| 117 | getWeeklyReportRequestByKey           | `GET P/weekly-report-requests/by-key/{key}`                                              | 保留：原请求状态及取消                   | [request](../../server/src/modules/ai/ai-weekly-reports.service.ts#L152)                          |
| 118 | getWeeklyReportRequest                | `GET P/weekly-report-requests/{requestId}`                                               | 保留：原请求状态及取消                   | [request](../../server/src/modules/ai/ai-weekly-reports.service.ts#L152)                          |
| 119 | streamWeeklyReport                    | `POST P/weekly-report-requests/stream`                                                   | 评估Q09/Q08：事实聚合/已有提前重放       | [stream](../../server/src/modules/ai/ai-weekly-reports.service.ts#L160)                           |
| 120 | cancelWeeklyReportRequest             | `POST P/weekly-report-requests/{requestId}/cancel`                                       | 保留：原请求状态及取消                   | [cancel](../../server/src/modules/ai/ai-weekly-reports.service.ts#L179)                           |
| 121 | listWeeklyReports                     | `GET P/weekly-reports`                                                                   | 评估Q05：摘要分页与筛选count             | [list](../../server/src/modules/reports/reports.service.ts#L188)                                  |
| 122 | getWeeklyReport                       | `GET P/weekly-reports/{reportId}`                                                        | 评估Q05：报告正文按需主键读取            | [get](../../server/src/modules/reports/reports.service.ts#L248)                                   |
| 123 | deleteWeeklyReport                    | `DELETE P/weekly-reports/{reportId}`                                                     | 评估Q05：删除/通知失效及幂等原子         | [remove](../../server/src/modules/reports/reports.service.ts#L259)                                |
| 124 | getProjectDashboard                   | `GET P/dashboard`                                                                        | 评估Q03/Q04：共享窄聚合减少回表          | [dashboard](../../server/src/modules/insights/insights.service.ts#L410)                           |
| 125 | listProjectRisks                      | `GET P/risks`                                                                            | 评估Q03/Q04：分类counts/候选/页内详情    | [risks](../../server/src/modules/insights/insights.service.ts#L201)                               |
| 126 | getWorkbench                          | `GET T/workbench`                                                                        | 评估Q06：兼容聚合重复成本                | [workbench](../../server/src/modules/insights/workbench-search.service.ts#L150)                   |
| 127 | getWorkbenchOverview                  | `GET T/workbench/overview`                                                               | 评估Q06：组内top-N/窗口输入量            | [overview](../../server/src/modules/insights/workbench-search.service.ts#L271)                    |
| 128 | getWorkbenchRequirements              | `GET T/workbench/requirements`                                                           | 评估Q06：组内top-N/窗口输入量            | [requirements](../../server/src/modules/insights/workbench-search.service.ts#L313)                |
| 129 | getWorkbenchDefects                   | `GET T/workbench/defects`                                                                | 评估Q06：组内top-N/窗口输入量            | [defects](../../server/src/modules/insights/workbench-search.service.ts#L346)                     |
| 130 | getWorkbenchRecent                    | `GET T/workbench/recent`                                                                 | 评估Q06：分支top-N与已有拆分             | [recent](../../server/src/modules/insights/workbench-search.service.ts#L372)                      |
| 131 | getWorkbenchRecentTasks               | `GET T/workbench/recent/tasks`                                                           | 评估Q06：分支top-N与已有拆分             | [recentTasks](../../server/src/modules/insights/workbench-search.service.ts#L399)                 |
| 132 | getWorkbenchRecentRequirements        | `GET T/workbench/recent/requirements`                                                    | 评估Q06：分支top-N与已有拆分             | [recentRequirements](../../server/src/modules/insights/workbench-search.service.ts#L426)          |
| 133 | listMyTasks                           | `GET T/my-tasks`                                                                         | 评估Q06：本人多状态排序和精确count       | [myTasks](../../server/src/modules/insights/workbench-search.service.ts#L118)                     |
| 134 | searchWorkspace                       | `GET T/search`                                                                           | 评估Q02：全文/编码/LIKE分别优化          | [search](../../server/src/modules/insights/workbench-search.service.ts#L481)                      |
| 135 | generateRiskAdvice                    | `POST P/risk-advice-requests`                                                            | 评估Q03/Q08：风险当前性/上下文/模型边界  | [generate](../../server/src/modules/ai/ai-risk-advice.service.ts#L29)                             |
| 136 | streamRiskAdvice                      | `POST P/risk-advice-requests/stream`                                                     | 评估Q03/Q08：风险当前性/上下文/模型边界  | [stream](../../server/src/modules/ai/ai-risk-advice.service.ts#L203)                              |
| 137 | cancelRiskAdviceRequest               | `POST P/risk-advice-requests/{requestId}/cancel`                                         | 保留：受权回查/取消                      | [cancel](../../server/src/modules/ai/ai-risk-advice.service.ts#L222)                              |
| 138 | getRiskAdviceRequestByKey             | `GET P/risk-advice-requests/by-key/{key}`                                                | 保留：受权回查/取消                      | [request](../../server/src/modules/ai/ai-risk-advice.service.ts#L225)                             |
| 139 | getRiskAdviceRequest                  | `GET P/risk-advice-requests/{requestId}`                                                 | 保留：受权回查/取消                      | [request](../../server/src/modules/ai/ai-risk-advice.service.ts#L225)                             |
| 140 | listTimeEntries                       | `GET P/time-entries`                                                                     | 评估Q05：受权明细/page/count             | [list](../../server/src/modules/timesheets/timesheets.service.ts#L510)                            |
| 141 | createTimeEntry                       | `POST P/time-entries`                                                                    | 保留：task/daily/entry固定锁与Decimal    | [create](../../server/src/modules/timesheets/timesheets.service.ts#L304)                          |
| 142 | updateTimeEntry                       | `PATCH P/time-entries/{entryId}`                                                         | 保留：task/daily/entry固定锁与Decimal    | [update](../../server/src/modules/timesheets/timesheets.service.ts#L383)                          |
| 143 | deleteTimeEntry                       | `DELETE P/time-entries/{entryId}`                                                        | 保留：task/daily/entry固定锁与Decimal    | [remove](../../server/src/modules/timesheets/timesheets.service.ts#L393)                          |
| 144 | getTimeSummary                        | `GET P/time-summary`                                                                     | 评估Q04：累计/区间/成员分母              | [summary](../../server/src/modules/timesheets/timesheets.service.ts#L591)                         |
| 145 | getTimePolicy                         | `GET T/my-time/policy`                                                                   | 略：本人策略配置少量行                   | [policy](../../server/src/modules/timesheets/timesheets.service.ts#L94)                           |
| 146 | getMyTimeSummary                      | `GET T/my-time/summary`                                                                  | 评估Q04：7天个人聚合/已拆分读取          | [myTimeSummary](../../server/src/modules/timesheets/timesheets.service.ts#L758)                   |
| 147 | getMyTimeRows                         | `GET T/my-time/rows`                                                                     | 评估Q04：7天个人聚合/已拆分读取          | [myTimeRows](../../server/src/modules/timesheets/timesheets.service.ts#L886)                      |
| 148 | getMyTime                             | `GET T/my-time`                                                                          | 评估Q04：7天个人聚合/已拆分读取          | [myTime](../../server/src/modules/timesheets/timesheets.service.ts#L784)                          |
| 149 | listPlatformAuditLogs                 | `GET /api/platform/audit-logs`                                                           | 评估Q05：精确count/组合索引/脱敏         | [list](../../server/src/modules/audit/audit.service.ts#L67)                                       |
| 150 | listTenantAuditLogs                   | `GET T/audit-logs`                                                                       | 评估Q05：精确count/组合索引/脱敏         | [list](../../server/src/modules/audit/audit.service.ts#L67)                                       |
| 151 | exportTasksExcel                      | `GET P/exports/tasks.xlsx`                                                               | 评估Q13：分批鉴权/完整生成后发送         | [open](../../server/src/modules/exports/exports.service.ts#L256)                                  |
| 152 | exportRequirementsExcel               | `GET P/exports/requirements.xlsx`                                                        | 评估Q13：分批鉴权/完整生成后发送         | [open](../../server/src/modules/exports/exports.service.ts#L256)                                  |
| 153 | exportTimeEntriesExcel                | `GET P/exports/time-entries.xlsx`                                                        | 评估Q13：分批鉴权/完整生成后发送         | [open](../../server/src/modules/exports/exports.service.ts#L256)                                  |
| 154 | exportDefectsExcel                    | `GET P/exports/defects.xlsx`                                                             | 评估Q13：分批鉴权/完整生成后发送         | [open](../../server/src/modules/exports/exports.service.ts#L256)                                  |
| 155 | createProject                         | `POST T/projects`                                                                        | 略：单项目元数据/管理写                  | [create](../../server/src/modules/projects/projects.service.ts#L85)                               |
| 156 | listProjects                          | `GET T/projects`                                                                         | 略：租户目标150项目                      | [list](../../server/src/modules/projects/projects.service.ts#L157)                                |
| 157 | getProject                            | `GET P`                                                                                  | 略：单项目元数据/管理写                  | [get](../../server/src/modules/projects/projects.service.ts#L203)                                 |
| 158 | updateProject                         | `PATCH P`                                                                                | 略：单项目元数据/管理写                  | [patch](../../server/src/modules/projects/projects.service.ts#L219)                               |
| 159 | getProjectManagement                  | `GET P/management`                                                                       | 略：单项目元数据/管理写                  | [get](../../server/src/modules/projects/projects.service.ts#L203)                                 |
| 160 | archiveProject                        | `POST P/archive`                                                                         | 略：单项目元数据/管理写                  | [lifecycle](../../server/src/modules/projects/projects.service.ts#L265)                           |
| 161 | restoreProject                        | `POST P/restore`                                                                         | 略：单项目元数据/管理写                  | [lifecycle](../../server/src/modules/projects/projects.service.ts#L265)                           |
| 162 | listProjectMembers                    | `GET P/members`                                                                          | 略：成员目标300且有界分页                | [members](../../server/src/modules/projects/projects.service.ts#L348)                             |
| 163 | addProjectMember                      | `POST P/members`                                                                         | 略：单项目元数据/管理写                  | [addMember](../../server/src/modules/projects/projects.service.ts#L474)                           |
| 164 | listProjectMemberCandidates           | `GET P/member-candidates`                                                                | 略：成员目标300且有界分页                | [members](../../server/src/modules/projects/projects.service.ts#L348)                             |
| 165 | listProjectMemberAddCandidates        | `GET P/member-add-candidates`                                                            | 略：成员目标300且有界分页                | [addCandidates](../../server/src/modules/projects/projects.service.ts#L399)                       |
| 166 | transferProjectLeader                 | `POST P/leader-transfer`                                                                 | 略：单项目元数据/管理写                  | [transfer](../../server/src/modules/projects/projects.service.ts#L543)                            |
| 167 | removeProjectMember                   | `DELETE P/members/{userId}`                                                              | 评估Q12：集合清空与失效原子性            | [remove](../../server/src/modules/projects/projects.service.ts#L602)                              |
| 168 | issuePasswordReset                    | `POST /api/platform/password-resets`                                                     | 保留：安全计算/令牌消费原子提交          | [requestReset](../../server/src/modules/recovery/recovery.service.ts#L63)                         |
| 169 | completePasswordReset                 | `POST /api/auth/password-resets/complete`                                                | 保留：安全计算/令牌消费原子提交          | [completeReset](../../server/src/modules/recovery/recovery.service.ts#L120)                       |
| 170 | exchangeDeveloperToken                | `POST D/token`                                                                           | 评估Q01：父PAT实时重验与窄投影           | [exchange](../../server/src/modules/developer-access/developer-session.service.ts#L35)            |
| 171 | developerContext                      | `POST D/context`                                                                         | 评估Q07/Q05：元数据组合/响应前最小重验   | [tenantContext](../../server/src/modules/developer-access/developer-context.service.ts#L85)       |
| 172 | developerProjects                     | `POST D/projects/query`                                                                  | 评估Q07/Q05：分页复用和受权范围          | [listMyProjects](../../server/src/modules/developer-access/developer-context.service.ts#L123)     |
| 173 | developerRequirements                 | `POST D/requirements/query`                                                              | 评估Q07/Q05：分页复用和受权范围          | [listRequirements](../../server/src/modules/developer-access/developer-context.service.ts#L339)   |
| 174 | developerRequirementContext           | `POST D/requirements/context`                                                            | 评估Q07/Q08：元数据组合/响应前最小重验   | [requirement](../../server/src/modules/developer-access/developer-context.service.ts#L379)        |
| 175 | developerCreateRequirement            | `POST D/requirements`                                                                    | 评估Q10：复用已有业务入口及其约束        | [createRequirement](../../server/src/modules/developer-access/developer-authoring.service.ts#L26) |
| 176 | developerCreateRequirementResource    | `POST D/requirements/resources`                                                          | 评估Q18：复用已有业务入口及其约束        | [createResource](../../server/src/modules/developer-access/developer-authoring.service.ts#L44)    |
| 177 | developerUploadRequirementResource    | `POST D/requirements/resource-uploads`                                                   | 评估Q13：复用已有业务入口及其约束        | [uploadResource](../../server/src/modules/developer-access/developer-authoring.service.ts#L65)    |
| 178 | developerTaskContext                  | `POST D/tasks/context`                                                                   | 评估Q07/Q08：元数据组合/响应前最小重验   | [task](../../server/src/modules/developer-access/developer-context.service.ts#L429)               |
| 179 | developerMyTasks                      | `POST D/tasks/query`                                                                     | 评估Q07/Q05：分页复用和受权范围          | [myTasks](../../server/src/modules/developer-access/developer-context.service.ts#L241)            |
| 180 | developerComments                     | `POST D/comments/query`                                                                  | 评估Q07/Q05：分页复用和受权范围          | [listComments](../../server/src/modules/developer-access/developer-context.service.ts#L348)       |
| 181 | developerStatusHistory                | `POST D/status-history/query`                                                            | 评估Q07/Q05：分页复用和受权范围          | [statusHistory](../../server/src/modules/developer-access/developer-context.service.ts#L352)      |
| 182 | developerMyDefects                    | `POST D/defects/query`                                                                   | 评估Q06/Q05：本人跨有权项目集合          | [listMine](../../server/src/modules/developer-access/developer-defects.service.ts#L41)            |
| 183 | developerDefectContext                | `POST D/defects/context`                                                                 | 评估Q10：详情/状态/CI复用缺陷服务        | [get](../../server/src/modules/developer-access/developer-defects.service.ts#L130)                |
| 184 | developerDefectState                  | `POST D/defects/state`                                                                   | 评估Q10：详情/状态/CI复用缺陷服务        | [update](../../server/src/modules/developer-access/developer-defects.service.ts#L134)             |
| 185 | developerDefectFix                    | `POST D/defects/fix`                                                                     | 评估Q10：详情/状态/CI复用缺陷服务        | [reportFix](../../server/src/modules/developer-access/developer-defects.service.ts#L159)          |
| 186 | developerCreateRequirementTasks       | `POST D/requirements/tasks`                                                              | 评估Q10：1–8任务同事务创建               | [createTasks](../../server/src/modules/developer-access/developer-planning.service.ts#L48)        |
| 187 | developerUpdateMyTask                 | `POST D/tasks/state`                                                                     | 评估Q10/Q14：状态/检查评论/通知原子写    | [update](../../server/src/modules/developer-access/developer-tasks.service.ts#L80)                |
| 188 | developerCompleteMyTask               | `POST D/tasks/complete`                                                                  | 评估Q10/Q14：状态/检查评论/通知原子写    | [complete](../../server/src/modules/developer-access/developer-tasks.service.ts#L83)              |
| 189 | listDeveloperTokens                   | `GET T/developer-tokens`                                                                 | 评估Q01：令牌受权列表与窄设置读取        | [list](../../server/src/modules/developer-access/developer-tokens.service.ts#L34)                 |
| 190 | createDeveloperToken                  | `POST T/developer-tokens`                                                                | 保留：发放/撤销立即生效                  | [create](../../server/src/modules/developer-access/developer-tokens.service.ts#L51)               |
| 191 | revokeDeveloperToken                  | `DELETE T/developer-tokens/{id}`                                                         | 保留：发放/撤销立即生效                  | [revoke](../../server/src/modules/developer-access/developer-tokens.service.ts#L83)               |
| 192 | listPlatformDeveloperGuides           | `GET /api/platform/developer-client-guides`                                              | 略：低频教程配置与有界列表               | [list](../../server/src/modules/developer-access/developer-guides.service.ts#L60)                 |
| 193 | createPlatformDeveloperGuide          | `POST /api/platform/developer-client-guides`                                             | 略：低频教程配置与有界列表               | [save](../../server/src/modules/developer-access/developer-guides.service.ts#L89)                 |
| 194 | getPlatformDeveloperGuide             | `GET /api/platform/developer-client-guides/{id}`                                         | 略：低频教程配置与有界列表               | [get](../../server/src/modules/developer-access/developer-guides.service.ts#L78)                  |
| 195 | updatePlatformDeveloperGuide          | `PATCH /api/platform/developer-client-guides/{id}`                                       | 略：低频教程配置与有界列表               | [save](../../server/src/modules/developer-access/developer-guides.service.ts#L89)                 |
| 196 | listDeveloperGuides                   | `GET T/developer-client-guides`                                                          | 略：低频教程配置与有界列表               | [list](../../server/src/modules/developer-access/developer-guides.service.ts#L60)                 |
| 197 | getDeveloperGuide                     | `GET T/developer-client-guides/{id}`                                                     | 略：低频教程配置与有界列表               | [get](../../server/src/modules/developer-access/developer-guides.service.ts#L78)                  |
| 198 | listRequirementTestCases              | `GET P/requirements/{id}/test-cases`                                                     | 评估Q15/Q05：最新双通道结果/分页前筛选   | [list](../../server/src/modules/testing/testing-cases.service.ts#L211)                            |
| 199 | createTestCase                        | `POST P/requirements/{id}/test-cases`                                                    | 保留：主键/需求保护及来源版本            | [create](../../server/src/modules/testing/testing-cases.service.ts#L326)                          |
| 200 | getTestBasis                          | `GET P/requirements/{id}/test-basis`                                                     | 保留：当前基线版本/资料元数据            | [get](../../server/src/modules/testing/testing-basis.service.ts#L122)                             |
| 201 | confirmTestBasis                      | `POST P/requirements/{id}/test-basis-confirmations`                                      | 评估Q08：文件并发有上限及来源重验        | [confirm](../../server/src/modules/testing/testing-basis.service.ts#L169)                         |
| 202 | startTestCaseGeneration               | `POST P/requirements/{id}/test-case-generations`                                         | 评估Q08：上下文加载/文件并发/重放        | [generate](../../server/src/modules/testing/testing-generation.service.ts#L171)                   |
| 203 | streamTestCaseGeneration              | `POST P/requirements/{id}/test-case-generations/stream`                                  | 评估Q08：上下文加载/文件并发/重放        | [stream](../../server/src/modules/testing/testing-generation.service.ts#L200)                     |
| 204 | getTestCaseGeneration                 | `GET P/requirements/{id}/test-case-generations/{requestId}`                              | 保留：请求状态按受权ID查回               | [request](../../server/src/modules/testing/testing-generation.service.ts#L959)                    |
| 205 | confirmTestCaseGeneration             | `POST P/requirements/{id}/test-case-generations/{requestId}/confirm`                     | 评估Q10：active计数复用/选择顺序原子     | [confirm](../../server/src/modules/testing/testing-generation.service.ts#L556)                    |
| 206 | getTestCaseMap                        | `GET P/requirements/{id}/test-case-map`                                                  | 保留：单需求视图按需投影                 | [caseMap](../../server/src/modules/testing/testing-cases.service.ts#L425)                         |
| 207 | listTestCases                         | `GET P/test-cases`                                                                       | 评估Q15/Q05：最新双通道结果/分页前筛选   | [list](../../server/src/modules/testing/testing-cases.service.ts#L211)                            |
| 208 | getTestCase                           | `GET P/test-cases/{caseId}`                                                              | 保留：主键/需求保护及来源版本            | [get](../../server/src/modules/testing/testing-cases.service.ts#L309)                             |
| 209 | updateTestCase                        | `PATCH P/test-cases/{caseId}`                                                            | 保留：主键/需求保护及来源版本            | [patch](../../server/src/modules/testing/testing-cases.service.ts#L521)                           |
| 210 | retireTestCase                        | `POST P/test-cases/{caseId}/retire`                                                      | 保留：主键/需求保护及来源版本            | [retireOrRestore](../../server/src/modules/testing/testing-cases.service.ts#L642)                 |
| 211 | restoreTestCase                       | `POST P/test-cases/{caseId}/restore`                                                     | 保留：主键/需求保护及来源版本            | [retireOrRestore](../../server/src/modules/testing/testing-cases.service.ts#L642)                 |
| 212 | createTestRun                         | `POST P/requirements/{id}/test-runs`                                                     | 保留：最多100项快照/租约/状态原子        | [create](../../server/src/modules/testing/testing-runs.service.ts#L237)                           |
| 213 | listTestRuns                          | `GET P/test-runs`                                                                        | 评估Q15：有效性集合化/谓词及精确count    | [list](../../server/src/modules/testing/testing-runs.service.ts#L529)                             |
| 214 | getTestRun                            | `GET P/test-runs/{runId}`                                                                | 保留：最多100项快照/租约/状态原子        | [get](../../server/src/modules/testing/testing-runs.service.ts#L423)                              |
| 215 | startTestRun                          | `POST P/test-runs/{runId}/start`                                                         | 保留：最多100项快照/租约/状态原子        | [start](../../server/src/modules/testing/testing-runs.service.ts#L748)                            |
| 216 | finishTestRun                         | `POST P/test-runs/{runId}/finish`                                                        | 保留：最多100项快照/租约/状态原子        | [finish](../../server/src/modules/testing/testing-runs.service.ts#L820)                           |
| 217 | cancelTestRun                         | `POST P/test-runs/{runId}/cancel`                                                        | 保留：最多100项快照/租约/状态原子        | [cancel](../../server/src/modules/testing/testing-runs.service.ts#L895)                           |
| 218 | submitHumanTestResult                 | `POST P/test-runs/{runId}/items/{itemId}/human-result`                                   | 保留：最多100项快照/租约/状态原子        | [reportResult](../../server/src/modules/testing/testing-runs.service.ts#L1068)                    |
| 219 | listTestCaseClarifications            | `GET P/test-cases/{caseId}/clarifications`                                               | 保留：单case有界读取/clarity修订         | [listByCase](../../server/src/modules/testing/testing-clarifications.service.ts#L73)              |
| 220 | createTestCaseClarification           | `POST P/test-cases/{caseId}/clarifications`                                              | 保留：单case有界读取/clarity修订         | [create](../../server/src/modules/testing/testing-clarifications.service.ts#L91)                  |
| 221 | resolveTestCaseClarification          | `POST P/test-cases/{caseId}/clarifications/{issueId}/resolve`                            | 保留：单case有界读取/clarity修订         | [resolve](../../server/src/modules/testing/testing-clarifications.service.ts#L222)                |
| 222 | listDefects                           | `GET P/defects`                                                                          | 评估Q05：筛选排序/page/count             | [list](../../server/src/modules/defects/defects.service.ts#L357)                                  |
| 223 | createDefect                          | `POST P/defects`                                                                         | 评估Q10/Q14：主键读写/来源/通知和CI幂等  | [create](../../server/src/modules/defects/defects.service.ts#L430)                                |
| 224 | getDefect                             | `GET P/defects/{id}`                                                                     | 评估Q10/Q14：主键读写/来源/通知和CI幂等  | [get](../../server/src/modules/defects/defects.service.ts#L423)                                   |
| 225 | updateDefect                          | `PATCH P/defects/{id}`                                                                   | 评估Q10/Q14：主键读写/来源/通知和CI幂等  | [patch](../../server/src/modules/defects/defects.service.ts#L566)                                 |
| 226 | transitionDefect                      | `POST P/defects/{id}/transition`                                                         | 评估Q10/Q14：主键读写/来源/通知和CI幂等  | [transition](../../server/src/modules/defects/defects.service.ts#L740)                            |
| 227 | reportDefectCiFix                     | `POST P/defects/{id}/ci-callback`                                                        | 评估Q10/Q14：主键读写/来源/通知和CI幂等  | [reportFix](../../server/src/modules/defects/defects.service.ts#L903)                             |
| 228 | getDefectHistory                      | `GET P/defects/{id}/history`                                                             | 评估Q05：对象历史稳定分页                | [history](../../server/src/modules/defects/defects.service.ts#L1042)                              |
| 229 | listProjectLabels                     | `GET P/labels`                                                                           | 略：项目标签最多100                      | [list](../../server/src/modules/labels/labels.service.ts#L27)                                     |
| 230 | createProjectLabel                    | `POST P/labels`                                                                          | 略：项目标签最多100                      | [create](../../server/src/modules/labels/labels.service.ts#L45)                                   |
| 231 | updateProjectLabel                    | `PATCH P/labels/{id}`                                                                    | 略：项目标签最多100                      | [patch](../../server/src/modules/labels/labels.service.ts#L99)                                    |
| 232 | deleteProjectLabel                    | `DELETE P/labels/{id}`                                                                   | 略：项目标签最多100                      | [remove](../../server/src/modules/labels/labels.service.ts#L134)                                  |

### MCP工具（POST /api/mcp）

当前27个工具由同一原生入口提供，GET/DELETE等非POST返回405。读结果保留响应前PAT/项目资格重验，写结果由原子事务保护，不把已提交写响应改成事务外重新鉴权失败。下表共享Q01/Q16/Q17，名称与注册逐项对应。

| 工具                      | 主要处置                                  | 注册入口                                                                 |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| create_requirement_tasks  | 评估Q10：批次创建                         | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L158) |
| update_my_task_state      | 评估Q10/Q14：状态原子写                   | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L168) |
| complete_my_task          | 评估Q10/Q14：完成/评论/通知原子写         | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L178) |
| get_tenant_context        | 评估Q01/Q07：最小实时资格与投影           | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L188) |
| list_my_projects          | 评估Q07/Q05：已有项目分组计数             | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L198) |
| list_my_defects           | 评估Q06/Q05：跨有权活动项目本人缺陷       | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L208) |
| get_project_context       | 评估Q07：有界项目/迭代元数据              | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L218) |
| list_my_tasks             | 评估Q05：本人任务有界分页                 | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L228) |
| list_requirements         | 评估Q05：需求摘要与精确count              | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L238) |
| get_requirement_context   | 评估Q07/Q08：元数据合并/可选正文/可选任务 | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L248) |
| get_task_context          | 评估Q07/Q08：按需需求上下文/保留历史迭代  | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L259) |
| list_comments             | 评估Q05/Q12：分页批量关系/读锁            | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L270) |
| list_status_history       | 评估Q05：对象历史分页                     | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L280) |
| list_defects              | 评估Q05：项目缺陷筛选                     | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L292) |
| get_defect_context        | 评估Q05：主键详情按需读取                 | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L302) |
| update_my_defect_work     | 评估Q10/Q14：父PAT与当前负责人/状态/版本  | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L312) |
| report_my_defect_fix      | 评估Q10/Q14：CI幂等与来源                 | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L322) |
| list_test_cases           | 评估Q15：最新双通道结果投影               | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L334) |
| get_test_case             | 评估Q15：主键正文/当前来源                | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L344) |
| get_test_run              | 评估Q15：最多100项快照与有效性            | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L354) |
| create_my_test_run        | 评估Q10/Q15：固定case集合原子快照         | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L366) |
| claim_my_test_run         | 评估Q15/Q16：身份/来源/租约CAS            | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L376) |
| heartbeat_my_test_run     | 评估Q01/Q16：最小资格校验/120秒租约CAS    | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L386) |
| report_my_test_result     | 评估Q15：当前来源与终态不可覆盖           | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L396) |
| finish_my_test_run        | 评估Q10/Q15：剩余项集合更新与最终租约CAS  | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L406) |
| cancel_my_test_run        | 评估Q15：取消与未完成项原子中断           | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L416) |
| mark_my_test_case_unclear | 评估Q15：有效租约及clarity修订            | [注册](../../server/src/modules/developer-access/mcp.controller.ts#L426) |
