# 后端性能优化清单

本文基于对 `server/` 后端代码、事务/锁、读模型、后台任务和部署配置的只读审计整理，并已于 2026-12-17 对照源码逐项核对关键事实。**尚未做压力测试和线上 profiling**：优先级按代码路径的风险与触发频率评估，实际处理前应结合慢查询日志、连接池指标、内存曲线和真实数据量确认。

每项按「现象 / 证据 / 触发场景 / 影响 / 优化建议 / 验收」记录；处理时只改当前项涉及的范围，不顺手做无关重构。原则是先用最小改动解决已证实的瓶颈，不预先引入新中间件、汇总表或通用框架。

## 优先级总览

| 编号 | 优先级 | 主题 | 主要位置 |
| --- | --- | --- | --- |
| P0-1 | P0 | 导出伪流式、内存与事件循环阻塞 | `server/src/modules/exports/` |
| P0-2 | P0 | 工作台搜索短词全表扫描与全文查询重复扫描 | `server/src/modules/insights/workbench-search.service.ts` |
| P0-3 | P0 | Dashboard / 项目总览实时聚合与并发重查询 | `server/src/modules/insights/`、`timesheets/project-time-facts.ts` |
| P0-4 | P0 | 连接池参数与只读事务长期占用连接（健康检查影响有限） | `server/src/infrastructure/database/prisma.service.ts`、`deploy/`、各读接口 |
| P0-5 | P0 | 热点行锁与大事务串行化 | `work-items`、`requirements`、`testing`、`workspace`、`timesheets` |
| P0-6 | P0 | developer REST 上下文多次事务、资源树加载全列 | `developer-access/developer-context.service.ts`、`requirements/requirement-resources.service.ts` |
| P0-7 | P0 | 原型包上传整块入内存与预览链路重复事务 | `attachments/`、`requirements/requirement-preview.service.ts` |
| P1-1 | P1 | 列表搜索未用全文索引、每页 count、部分偏移分页 | requirements / tasks / defects / iterations / projects / workspace / timesheets |
| P1-2 | P1 | 后台任务空转轮询、通知扫描逐行查询、保留清理缺索引 | `jobs/`、`notifications/reminders.service.ts`、`requirements/requirement-changes.service.ts`、保留清理 |
| P1-3 | P1 | 重复鉴权 SQL 与幂等响应整份入库 | `access/access.service.ts`、`common/utils/idempotency.ts` |
| P1-4 | P1 | 进程内限流/并发槽位在双副本下翻倍 | `common/utils/query-budget.ts`、`attachments.service.ts`、`deploy/nginx/` |
| P2-1 | P2 | 工作台查询整理（缓存与汇总表仅在测量后评估） | `insights/` |
| P2-2 | P2 | 日志与定时任务降噪（无需 leader 选举） | `app.module.ts`、`health/`、定时 enqueue |
| P2-3 | P2 | 测试用例导入主线程解析（观察项） | `testing/testing-import.service.ts`、`testing-import-parser.ts` |

---

## P0 高影响

### P0-1 导出伪流式：内存膨胀与事件循环阻塞

- **现象**：Excel 导出虽以异步生成器包装，但所有行先累积在内存工作簿中，最后一次性 `writeBuffer()`；XMind 导出整棵树驻留内存并用 JS 逐字节计算 CRC32、多次复制整包。
- **证据**：
  - `server/src/modules/exports/xlsx.ts:15-39`：`sheet.addRow` 累积全部行，`bytes` 仅按 `JSON.stringify(values)` 源文本计数（上限 5MiB），未计入 cell 对象膨胀。
  - `server/src/modules/exports/exports.service.ts:440-587`：`open()` 在 `runHeavyQuery` 槽位内等待客户端消费完整个流。
  - `server/src/modules/exports/xmind.ts:13-17,44-80,110-154`：JS 循环 CRC32（Node 22 已有 `zlib.crc32`，`prototype-bundle.ts` 已在用）、`Buffer.concat` 多次复制。
  - `deploy/nginx/nginx.conf`：导出路由落在 `/api/`，`proxy_read_timeout 15s`（35s 仅预览路由）；生成完成前无字节输出，超过 15s 会先触发 504。
  - `deploy/nginx/api-proxy.inc`：配置了 `proxy_next_upstream error timeout http_502 http_503 http_504` 与 `proxy_next_upstream_tries 2`，15s 读超时可能触发重试到另一副本（是否实际重试取决于超时前响应头是否已发送给客户端，需实测）。
- **触发场景**：导出几千行以上，或含长文本单元格；多人同时导出。
- **影响**：`--max-old-space-size=192` 下易 OOM；`writeBuffer()` 同步阻塞事件循环；生成慢时触发 Nginx 15s 读超时，且可能被 `proxy_next_upstream` 重试到另一副本，导致同一大导出在两个进程各跑一遍；长时间占用重查询槽位导致其他重查询 429。
- **优化建议**：改为真正的流式 XLSX 写入（如 ExcelJS streaming workbook writer 落临时文件后流式回传）；按估算 cell 数/堆占用限流而非仅源文本字节；限制单次导出行数。XMind 改用内置 `zlib.crc32`、减少整包 `Buffer.concat` 复制，并限制规模。异步任务化导出、worker_thread 仅在大导出确认影响在线请求后再考虑。
- **验收**：大导出期间堆峰值可控、无 OOM；事件循环延迟无秒级阻塞；导出不再占满重查询槽位。

### P0-2 工作台搜索：短词回退全表 LIKE，全文查询重复扫描与计数

- **现象**：长度 1 的中文/字母或纯符号查询走前导通配符 `LIKE '%q%'`；全文查询把三张表 `UNION ALL` 后，结果页与 `COUNT` 计数各执行一遍同一段 `${source}`；每次请求还查询一次 `@@ngram_token_size`（该值在 compose 固定为 2）。
- **证据**：
  - `server/src/modules/insights/workbench-search.service.ts:527-534,578-588`（短词/特殊字符判定、ngram 配置查询）。
  - `server/src/modules/insights/literal-search-query.ts:13-40`：`LIKE '%q%'` + `NO_MERGE` 物化 `search_matches`；计数读取已物化 CTE，并不会重跑各分支（全文分支才会因 `${source}` 重复嵌入再跑一遍）。
  - `server/src/modules/insights/workbench-search.service.ts:495-522,564-577`（三表 `UNION ALL`、全量排序、`COUNT(*)` 重复跑）。
  - `deploy/compose.yaml:53`（`--ngram-token-size=2`）。
- **触发场景**：任意单字/符号搜索；常见词命中数万行；翻页时每页重算。
- **影响**：对 `title`/`description_md`（MEDIUMTEXT）全表扫描，CPU 飙升；高并发下打满 `runHeavyQuery`，返回 429/504。
- **优化建议**：短词/特殊字符不做无索引 LIKE（明确最少 2 字符，或短词只做业务编号精确/前缀匹配）；`ngram_token_size` 启动时读取一次缓存（或与固定配置同源）；全文计数只在首页执行（service 已有 `includeTotal` 参数，controller 目前未暴露该参数，可由服务端按 `input.cursor` 是否存在自动传 `false`；前端已只读第一页 `total`），或合并为一次窗口计数。暂不引入外部搜索引擎或额外 ngram 索引列。
- **验收**：单字/常见词搜索不再全表扫描；搜索 P95 与 429/504 比例下降；`EXPLAIN` 不再出现大范围全表扫描或 filesort 全量集合。

### P0-3 Dashboard / 项目总览无缓存、实时全量聚合

- **现象**：仪表盘和项目总览每次请求对任务、需求、迭代、工时做全量聚合（累计工时、状态分布、负载、迭代延期、最近动态等），无缓存；同一项目总览页一打开就并发发起 3 个重查询（summary、workload、delays），在单进程内正好占满同租户 3 个重查询槽位（`runHeavyQuery` 的计数是进程内的，双副本各自独立计数）。多个聚合按 `RepeatableRead` 放在一个只读事务里以保持快照一致，但事务会占用一个连接。
- **证据**：
  - `server/src/modules/insights/insights.service.ts:95-115,160-340`（多个聚合查询、`RepeatableRead` 事务、`timeout: 15000`；`access.project` 无 `protect` 时走单条 SQL `readProject`，不加锁）。
  - `server/src/modules/insights/project-overview.ts:49-104,105-164,165-267`（overview 多次 COUNT/SUM、相关子查询）。
  - `server/src/modules/timesheets/project-time-facts.ts:75-92`（`projectHoursSql` 按任务分组全量项目工时）与 `insights.service.ts:176-186`（dashboard 的 `scoped_entries` CTE）。
  - `web/src/features/projects/project-overview-page.tsx:78-95`（summary/workload/delays 并发请求；blocked/overdue 走非 heavy 分支）。
- **触发场景**：每次打开工作台/项目总览；刷新或同租户其他重查询（搜索、导出、开发者上下文）与总览并发。
- **影响**：MySQL 0.5 CPU / 768MB 配置下聚合打满；同一进程内同租户第 4 个并发重查询返回 429（双副本各自计数）；长快照事务占用连接池。
- **优化建议**：先精简单次请求内的查询，减少全量分组与逐行子查询；确认 `timeout: 15000` 与连接占用是否必要；保留总览页五个模块的独立并行请求（接口拆分是为了各模块更快出数、独立刷新，不通过合并接口或串行化页面规避并发），可在不改变前端请求方式的前提下重新评估哪些接口计入 heavy 预算。只有当慢查询与真实重复访问证明确实需要时，再考虑进程内短 TTL 缓存（明确双副本各自的过期窗口，避免额外引入 Redis）；累计工时汇总表/增量表属于结构性改动，先不做。
- **验收**：重复打开总览的 DB 查询次数/耗时明显下降；单页打开不再触发同进程同租户 429；若加缓存，数据更新后按约定 TTL 收敛。

### P0-4 连接池参数与只读事务长期占用连接（健康检查影响有限）

- **现象**：每进程 `connection_limit=10`、`pool_timeout=2`，双副本共 20 连接；默认事务 `maxWait: 200ms`、`timeout: 5s`；多处纯读接口仍包在交互式 `$transaction` 中独占连接。健康检查每 10 秒执行一次 `SELECT 1`（单次查询开销可忽略）。
- **证据**：
  - `server/src/infrastructure/database/prisma.service.ts:13`（全局事务默认值）。
  - `deploy/compose.yaml:15,20,29-30`（连接池参数、`--max-old-space-size=192`、tmpfs）。
  - `server/Dockerfile:28`（`HEALTHCHECK` 每 10s 调 `/api/health/ready`）。
  - `server/src/modules/health/health.controller.ts:29-57`（已区分 `/live` 与 `/ready`；ready 仅执行一条 `SELECT 1`）。
  - 读路径包事务：`audit/audit.service.ts:81`（列表+计数+查用户名）、`notifications/notification-reads.service.ts:54,121,132,170,180`、`insights/workbench-search.service.ts` 多处、`insights/insights.service.ts:104`、`exports/exports.service.ts:106,403`。
- **核对说明**：Compose 的 `restart: unless-stopped` 不会因为 Docker `HEALTHCHECK` 为 unhealthy 而重启容器；`depends_on: condition: service_healthy` 只影响启动顺序；Nginx upstream 摘除基于实际请求失败。健康检查不是 P0 放大因素，也不建议为 ready 结果做短缓存（会掩盖数据库不可用）。
- **触发场景**：高并发请求或几个慢查询/慢导出同时进行时连接池耗尽；DB 稍慢时 `maxWait: 200ms`/`pool_timeout: 2` 直接 500/503。
- **影响**：正常请求等待连接超时失败；交互式事务长期占住连接，放大连接池压力。
- **优化建议**：对单语句或不需要跨查询快照的纯读路径移除 `$transaction`（或改为单条 SQL/只读查询）；对确实需要快照一致的多查询读路径保留事务但缩短耗时；按实际慢查询评估 `maxWait`、`timeout`、`pool_timeout` 与连接上限，避免过紧阈值把正常慢请求放大成失败。健康检查保持现状即可。
- **验收**：连接池等待与超时失败率下降；纯读接口不再无谓占用交互式事务；DB 短暂抖动时恢复后自动可用。

### P0-5 热点行锁与大事务串行化

- **现象**：多处写路径使用过宽的行锁或长事务，把同项目/同需求的正常写操作串行化。核对后真正高风险的是前两项与 workspace 成员停用；工时批量上报与开发者批量建任务有上限约束，影响有限。
- **证据**：
  - `server/src/modules/work-items/work-item-commands.service.ts:186-187,446-447,608-610`：需求/任务重开、删除时对项目所有迭代行 `SELECT ... FOR UPDATE`（同时持有 `exclusiveProject` 项目行 `FOR UPDATE`）。该全局迭代锁可能用于与迭代发布流程保持锁序，改前须核对锁目的及其他不走项目锁的写路径，不能直接删。
  - `server/src/modules/requirements/requirement-changes.service.ts:229-332`：每次需求内容变更在写事务内重写完整 `snapshotJson`（含正文），`record()` 内再次 `FOR UPDATE` 读需求并重复查询 manifest（resources + attachments）。调用方 `requirements.patch`、资源保存/删除链路此前已在同一事务中持有需求行 `FOR UPDATE`，因此这次重复 `FOR UPDATE` 是同事务内的多余 SELECT，不增加跨事务锁等待；真正成本是完整快照重写与 manifest 查询。
  - `server/src/modules/testing/testing-cases.service.ts:146-166`：同一需求下所有用例写操作被需求行 `FOR UPDATE` 串行化（注释明确为故意串行化，改前需评估用例编号/快照一致性依赖）。
  - `server/src/modules/workspace/workspace.service.ts:459-513`：成员移除/停用时把项目/需求/任务/临时附件全量 ID 读入内存并锁行。
  - `server/src/modules/timesheets/timesheets.service.ts:601-693`：批量上报上限 48 条（`timesheets/dto/time-reports.dto.ts:40`），循环内按任务排序逐条 `FOR UPDATE`、逐条 insert/audit；按当前用户当天上报，天然只串行自己的请求，属 P1/P2 级优化。
  - `server/src/modules/developer-access/developer-planning.service.ts:56-60` + `tasks.service.ts:384-426`：单事务内逐条创建任务，但 `tasks` 输入上限为 8 个（`developer-planning.dto.ts:36`，`planningCommit` 也为 8，见 `:42`）；1000 只是 `expectedTasks`/关联任务数量上限，并非一次创建 1000 个任务。并非 P0 热点。
- **触发场景**：同项目多人同时操作迭代/需求/任务；同一需求多人更新用例；高频编辑大段描述/验收标准；成员停用时名下数据量大。
- **影响**：锁等待与超时；长事务持锁阻塞无关写；大结果集跨网络传输并驻留内存；`requirementSourceSnapshots` 每次内容变更插入完整快照，表体积随编辑次数增长（`requirement-changes.service.ts:245-271`）。
- **优化建议**：迭代全表锁先确认是否因锁序必需，再决定是否收窄；`record()` 复用调用方已读取/已锁定的需求字段，避免同事务重复 `FOR UPDATE` 查询与重复 manifest 查询；快照若确认为写入/存储瓶颈，再评估增量快照或引用式存储（结构性改造，先测量）；用例需求行锁保留并发语义，仅在同需求并发写冲突有证据时再细化；成员停用/移除的分批处理需保持事务原子性与锁序，先测量再改。工时可把循环内任务校验改为批量 `IN` 查询。
- **验收**：同项目并发写不再因无关操作互相阻塞；需求编辑的锁持有时间与 SQL 数明显下降；无锁等待超时；权限/版本/快照语义不变。

### P0-6 developer REST 上下文多次事务、资源树加载全列

- **现象**：读取一次需求/任务上下文会串联多个独立事务，重复鉴权、重复读资源树与文件；资源树查询无 `select`，把 attachments 整行（含 `prototypeBundle` JSON）拉出。
- **证据**：
  - `server/src/modules/developer-access/developer-context.service.ts:475-581`：`requirement()`/`task()` 依次调用多个服务，每个服务各自开事务和鉴权。`requirement()` 最重路径（带 `resourceId`、含关联任务、有迭代）最多 7 个事务（`requirements.get`、`resources.list`、`resources.text` 内 3 个、`tasks.list`、`iteration`），不带 `resourceId` 时约 4 个；`task()` 常规约 5～6 个事务（`includeRelatedTasks` 等可选开关全部开启时最多约 8 个）。这些事务里 `access.project(..., { tx })` 未传 `protect`/`write`，走 `readProject()` 单条 SQL，不是多层 `FOR SHARE` 锁式鉴权；只有 `codingRules.get` 显式传了 `protect: true`。总 SQL 数约 15～30 条（视参数而定），并非 7～12 个事务 / 20～40 条 SQL。
  - `server/src/modules/requirements/requirement-resources.service.ts:453-524`：文件读取链路 3 个事务（预读、对象存储读后复验、内容一致性复验）+ 1 次对象存储读；**这些复验用于防止外部 I/O 期间权限/版本变化，不能当作重复去掉**。
  - `server/src/modules/requirements/requirement-resources.service.ts:74-116`：`list()` 中 `attachments.findMany` 无 `select`，加载全部列；`prototypeBundle` 只用于 `bundleInfo`。
  - `server/src/modules/developer-access/developer-work-items.controller.ts:98-106`：读接口在 service 完成后再次 `authorize`（`access.project` 无事务时走单条 SQL `readProject`，成本不高，属于慢操作后的实时复验，建议保留），并对响应 `JSON.stringify` 校验 1MB 上限。
- **触发场景**：AI 每次读取需求/任务上下文（自动开发高频调用）。
- **影响**：单次请求 SQL 数与连接占用增加；大附件 JSON 反复反序列化，内存与延迟随附件放大。
- **优化建议**：资源树查询加 `select`（或用摘要列/仅取 `bundleInfo` 所需字段）；减少目录与正文读取重复的 `parent`/`node`/`attachment` 查询，能复用已读数据时复用（保留 I/O 后复验）；在服务内部可复用已授权的 `ProjectContext` 时减少重复校验；合并事务为较大重构，可先做 `select`、复用已读数据和同事务传参的低风险部分，不急着把各 service 接口改成统一 tx。保留 controller 最终复验与大小限制。
- **验收**：任务上下文接口的事务数和 SQL 数显著下降；资源树响应不再携带无关大字段；P95 延迟下降。

### P0-7 原型包上传整块入内存与预览链路重复事务

- **现象**：tar.gz 原型包先整包 `readFile` 再 `gunzip`，解压后整包仍在内存；zip 按条目流式读取但每个成员仍 `buffer()` 整块入内存；上传/读并发槽位仅在进程内计数。预览静态资源每个请求在对象存储读前后多次鉴权事务。
- **证据**：
  - `server/src/modules/attachments/prototype-bundle.ts:157-189,218-288`（tar.gz 整包 `readFile`/`gunzip`；成员 buffer 读入并写 tmpfs；解压总量上限 20MiB、128 个文件）。
  - `server/src/modules/attachments/attachments.service.ts:75-128,280-283,340-348`（进程内并发槽位当前 upload 8/租户 4、read 32/租户 16；临时目录）。
  - `server/src/modules/attachments/attachments.service.ts:497-601`（`content`/`prototypeAsset` 在存储读前后各做一次 `readable` 复验；`prototypeText` 整文件缓冲但受 20MiB 上限约束）。
  - `server/src/modules/requirements/requirement-preview.service.ts:92-135`：每个资源请求执行 `authorize()` 两次 + `prototypeAsset` 内 `readable()` 两次，共 4 个事务包围 1 次存储读取；前/后复验用于实时授权，**不应整体删掉第二次复验**。
  - `deploy/compose.yaml:29-30`（`/tmp` tmpfs 256MB）。
- **触发场景**：多个用户同时上传接近 20MiB 的原型包；打开含几十个 CSS/JS/图片的原型页面；多人并发预览大型 HTML。
- **影响**：单进程峰值内存可超过 192MB 堆导致 OOM；tmpfs 写满 ENOSPC；预览资源请求的 DB 查询次数被放大。
- **优化建议**：优先下调单进程 upload 并发上限（例如 upload 总量 1～2）并验证 20MiB 样本的峰值内存；若仍需支持高并发大包，再考虑流式解压落盘（需评估依赖与 tar 解析复杂度）。预览资源请求合并 I/O 前的重复授权/元数据读取（把已授权 scope 传入 `prototypeAsset`/`readableInTransaction`），保留 I/O 后的一次实时复验；不按 ticket 短缓存授权结果（会破坏失权即时生效）。暂不引入共享存储计数/Redis；如确需跨副本保护，可在 Nginx 层做简单限流。
- **验收**：大原型上传期间内存与 tmpfs 使用受控；预览资源请求的 DB 事务数明显减少且失权后仍及时拒绝；无 OOM/ENOSPC。

---

## P1 中影响

### P1-1 列表搜索未用全文索引、每页 count、部分偏移分页

- **现象**：多个列表的搜索使用 `contains`（`LIKE '%…%'`），未使用已有的 FULLTEXT 索引；每页都执行 `count(*)`；迭代/成员/项目/工时等使用 `skip/take` 或原生 `LIMIT/OFFSET` 偏移分页。
- **核对说明**：
  - `requirements`/`tasks`/`defects` 搜的是 `code/title` 或 `keyword`（`requirements.service.ts:133`、`tasks.service.ts:193`、`defects.service.ts:312`），`iterations` 搜 `name/code`（`iterations.service.ts:106`）；现有 `ft_req_text`/`ft_task_text`（`schema.prisma:452,518`）只覆盖 `title + descriptionMd`，直接改 `MATCH` 会漏掉编号/名称搜索，且这些查询本身带 `tenant_id + project_id` 条件，是项目内扫描而非全表扫描。项目内数据量到数千条时是否成为瓶颈需慢查询证实。
  - 同类 `contains` 还存在于：缺陷导出关键字（`exports.service.ts:255`）、项目/租户成员按显示名搜索（`projects.service.ts:377,444`）、业务模块名搜索（`business-modules.service.ts:71`）；各自受项目/分页范围限制，优先级同样较低。
  - `ft_comment_text`（`schema.prisma:730`）已用于工作台评论搜索，只是列表接口未用。
  - 每页 `count` 确实存在（`requirements.service.ts:153-167`、`tasks.service.ts`、`defects.service.ts:327`）；`requirements/tasks/defects` 已用游标分页，偏移分页主要在 `iterations/projects/workspace/timesheets` 的部分列表。
- **触发场景**：项目内数据到数千/数万条且带搜索词；深层翻页。
- **影响**：`LIKE '%q%'` 扫描项目内全部行；每页重复 count；深页扫描并丢弃大量行。
- **优化建议**：先把编号/名称的前缀匹配与 `title` 搜索拆开处理（编号可等值/前缀走索引）；只有慢查询与项目数据量证明需要时，再为列表搜索引入 FULLTEXT 或独立索引列。`total` 可考虑仅首页计算或单独接口（先核对前端是否需要每页精确 total）；偏移分页只在出现深页变慢的列表按需改游标，不统一重构全部分页。
- **验收**：带搜索的列表在高数据量下 `EXPLAIN` 走合适索引；翻页不再重复全量 count；深页耗时平稳。

### P1-2 后台任务空转轮询、通知扫描逐行查询、保留清理缺索引

- **现象**：jobs 队列每副本每秒执行 `recoverExpired` + `claimOne`（空转也各开一次事务）；需求变更通知扫描每副本每 60 秒逐行查询失败 job 并逐条 `createMany`；保留清理按批处理但查询缺合适索引。
- **核对说明**：
  - `server/src/modules/jobs/jobs.scheduler.ts:29-50`、`jobs/jobs.service.ts:63-100,145-162`：轮询确实存在；claim 使用 `SKIP LOCKED`，已有 `idx_jobs_claim(status, run_at)`、`idx_jobs_expiry(status, lease_expires_at)`。
  - `server/src/modules/notifications/reminders.service.ts:78-174`：提醒扫描本身已经作为 `due_reminder` 扫描 job 经 jobs 认领执行（去重后单 worker），每副本每分钟只是 `createMany skipDuplicates` 入队；`commitDue` 内多次 `FOR SHARE`/`FOR UPDATE` 是按任务执行时的鉴权保护。
  - `server/src/modules/requirements/requirement-changes.service.ts:694-738`：`enqueueDue` 直接在每副本定时执行，逐行 `findFirst` 失败 job + 逐条 `createMany`，是真正的逐行查询点。
  - `server/src/modules/audit/audit-retention.service.ts:59`、`jobs/idempotency-retention.service.ts:57`、`notifications/reminders.service.ts:264`：均已用 `LIMIT 1000/200` 分批并续排下一页；问题在 `audit_logs` 只有 `(tenant_id, created_at)`/`(actor_user_id, created_at)`/`action` 索引，缺 `(created_at, id)`；`jobs` 的成功任务清理按 `status='succeeded' AND updated_at < ? ORDER BY id`，现有 `(status, run_at)`/`(status, lease_expires_at)` 无 `updated_at`；`idempotency_keys` 已有 `idx_idem_expires(expires_at)`，基本可用。
- **触发场景**：任务/审计/幂等数据量达到十万级；大量需求编辑产生待通知缓冲。
- **影响**：持续空转事务与重复写；清理全表扫描 + filesort 占用连接；通知入队逐个查询。
- **优化建议**：补缺失索引（如 `audit_logs(created_at, id)`、`jobs(status, updated_at, id)`；`jobs(status, run_at, type, id)` 视 `EXPLAIN` 决定）；需求变更通知的失败 job 过滤改为一次批量 `IN` 查询，并把该扫描也交给 jobs 认领或降低入队频率；轮询空转可在连续 idle 后轻量退避（可选）；保留清理已有分批逻辑，不需要重写为按时间范围分批。
- **验收**：清理任务查询 `EXPLAIN` 走索引、耗时稳定；需求变更通知入队 SQL 数从逐行降为常数条；空转轮询事务数下降；无重复入队。

### P1-3 重复鉴权 SQL 与幂等响应整份入库

- **现象**：`access.service` 的 account/tenant/project 层层重复查询；普通 JWT 写路径约 6～8 条鉴权 SQL（`account` 2 条 + `tenant` 2 条 + `project` 2 条；个人访问令牌再加 token/settings 共约 8 条），先显式 `access.tenant` 再 `access.project` 的重复调用处约 10～15 条，并持 `FOR SHARE`；幂等记录把完整响应写入 `idempotency_keys.response_json` 保留 7 天。
- **证据**：
  - `server/src/modules/access/access.service.ts:96-222`（每次 `project()` 都会重新执行 `account`/`tenant`）。
  - `server/src/modules/projects/projects.service.ts:504-512,583-593,661-671`、`server/src/modules/timesheets/timesheets.service.ts:791-794`（先显式 `access.tenant`，`access.project` 内部又查一次）。
  - `server/src/modules/projects/project-coding-rules.service.ts:42-51`（只读 `get` 用了 `{ tx, protect: true }` 走锁式鉴权）。
  - `server/src/common/utils/idempotency.ts:72-111`（写入 `responseJson: result`）。大响应的实际来源是部分接口：需求创建响应含 `documents`（`requirementResponse`，`descriptionMd` 与 `acceptanceCriteriaMd` 各上限 100KiB，`requirements.dto.ts:109-115`、`work-item.dto.ts:5-8`）；需求 PATCH 响应也含 `documents` 与文档字段（`requirements.dto.ts:117-131`）；测试用例导入响应最多 500 条错误明细（`testing-import.dto.ts:12-18`）。建议先统计 `idempotency_keys.response_json` 行大小分布再决定是否裁剪。
- **触发场景**：任意受保护写请求；成员管理、工时修改、规则读取；大响应幂等写入。
- **影响**：写请求前置成本高、锁范围扩大；幂等表体积与写放大（随实际大响应接口而定）。
- **优化建议**：`access.project` 支持复用已校验的 `AccountContext/TenantContext`；删除调用方多余的 `access.tenant`；纯读规则去掉 `protect: true`（单条 `readProject` 即可）；幂等响应先测量体积和增长，确有大行再针对个别接口裁剪错误明细/大字段（同时保持重放响应契约）。
- **验收**：单次写请求鉴权 SQL 数下降；规则读取不再持有 `FOR SHARE`；幂等表增长与大响应写入成本可控。

### P1-4 进程内限流/并发槽位在双副本下翻倍

- **现象**：`runHeavyQuery`、附件上传/读槽位、`@fastify/rate-limit` 都使用进程内内存计数，双副本下实际阈值翻倍；Nginx 未配置 `limit_req`。
- **证据**：
  - `server/src/common/utils/query-budget.ts:4-32`：`MAX_ACTIVE=6`、`MAX_PER_TENANT=3`。
  - `server/src/modules/attachments/attachments.service.ts:75-128`（in-process upload/read slots）。
  - `server/src/bootstrap/setup-app.ts:29-32`、`server/src/modules/identity/cookie-write.decorator.ts:12`：共 6 个 `@CookieWrite()` 端点，其中 4 个启用进程内限流（`auth.controller.ts:60,67,117` 与 `recovery.controller.ts:28`，另 `auth.controller.ts:81,99` 无 `rateLimit`）。
  - `deploy/nginx/nginx.conf`、`deploy/nginx/api-proxy.inc`（无 `limit_req`）。
- **触发场景**：双副本并发访问；防刷或防 DB 过载场景。
- **影响**：全局保护阈值翻倍（12 个并发重查询）；同租户并发上限变为 6。另注意项目总览单页就会并发 3 个重查询，调整上限时需同步评估该页是否应计入 heavy 预算，否则单页打开仍可能占满槽位。
- **优化建议**：按副本数直接调整进程内常量或明确“单副本阈值”语义；对 auth/recovery 限流如需按全局生效，可在 Nginx 加简单 `limit_req`（按 IP，语义与内存限流不同，需确认）；暂不引入 Redis/共享计数存储。
- **验收**：双副本下总并发/速率符合设定阈值，且正常总览页不因阈值误伤。

---

## P2 持续优化

### P2-1 工作台查询整理（缓存与汇总表仅在测量后评估）

- `workbench()`/`recent()` 的跨项目 `UNION ALL`（`workbench-search.service.ts:250,425`）各分支没有先按 `updated_at DESC LIMIT` 再合并，很可能需要把当前用户项目的全部任务/需求物化后排序取 10 条（取决于 MySQL 优化器，需 `EXPLAIN` 确认）；手工把 `ORDER BY + LIMIT` 下沉到各分支是确定有效的改法。单表版 `recentTasks`/`recentRequirements`（`workbench-search.service.ts:452,479`）查询条件只有 `tenant_id` 和 `EXISTS(project_members ...)`，没有 `project_id` 等值条件却要求 `ORDER BY updated_at DESC, id DESC LIMIT 10`；现有 `(tenant_id, project_id, updated_at)` 索引无法跨项目排序，预计仍需 filesort，若要优化需评估 `(tenant_id, updated_at, id)` 类索引。
- `myTasks` 每页都执行 `count`（`workbench-search.service.ts` 的 `myTasks`），可考虑仅首屏返回 total；当前 WHERE 使用 `currentProjects` 的 `EXISTS` 判权而非直接 `t.project_id = ?`，索引候选应优先核对 `(tenant_id, assignee_id, status, updated_at, id)` 或 `(tenant_id, assignee_id, updated_at, id)`，且 `status IN (...)` 是否影响排序需以 `EXPLAIN` 验证。
- `workbench()`/`overview()` 的任务/缺陷分组使用 `ROW_NUMBER() OVER(PARTITION BY groupName ...)` + `COUNT(*) OVER(PARTITION BY groupName)`，`defects()` 也同样做窗口计算（`workbench-search.service.ts:208,266,329,405`；分别对应 `workbench()` 任务/缺陷、`overview()` 任务、`defects()`），查询都带 `MAX_EXECUTION_TIME(2000)`；单用户跨项目任务/缺陷很多时每次打开工作台都会排序全量候选，需用 `EXPLAIN` 确认 `idx_tasks_assignee_status`/`idx_defects_assignee_updated` 等索引是否生效。
- 读模型缓存、dashboard/overview 汇总列或增量表会引入双副本一致性和回填成本，**仅在慢查询日志/内存指标证明需要后再评估**，不作为默认改动。
- 租户设置、成员权限等高频小表读的缓存同理，先测量连接池等待与 query 时间再决定。

### P2-2 日志与定时任务降噪（无需 leader 选举）

- pino-http 会记录健康检查请求；job 执行/成功也逐条打日志（`jobs.service.ts:188-211`）。可将 `/api/health/live|ready` 从访问日志过滤或降级，job 完成日志降为 debug/采样，减少日志体积与 IO。
- 60 秒定时任务（提醒、审计、幂等保留）的每副本 `createMany skipDuplicates` 是幂等且开销很小，不需要单副本 leader 选举或随机抖动；真正值得改的是 `requirement-changes.service.ts` 的逐行入队（见 P1-2）。
- `pinoHttp.redact` 已覆盖 `authorization`、`cookie`、`set-cookie`，URL 已去 query 并隐去预览 token；无新增证据前无需扩展。

### P2-3 测试用例导入主线程解析（观察项）

- `testing-import.service.ts:40-78` 的 `readFile` 将最多 5MiB 上传文件整块读入内存，`parseExcelCases` 调用 ExcelJS `workbook.xlsx.load`（`testing-import-parser.ts:145-151`），`parseXmindCases` 解析 ZIP 中 JSON（ZIP 上限 10MiB）并 `JSON.parse`，均在主线程执行；导入链路未接入 `runHeavyQuery`，也没有进程内并发槽位。
- 现有上限已比较严格：5MiB 文件、ZIP 10MiB、500 行、33000 个 XMind 节点、单需求 200 条活跃用例，因此单次开销总体可控。若实际出现多人并发导入大表导致事件循环或堆压力，再评估纳入 heavy 预算或加并发限制；当前不列 P0/P1，也不需要引入 worker_thread。

---

## 明确不建议优先做的（避免过度设计）

- 为限流/并发槽位引入 Redis 或其他共享存储：当前只有 2 个副本，先按副本数调整常量或使用简单 Nginx 限制。
- 为 dashboard/overview 建汇总表/增量表或引入外部搜索引擎：没有慢查询和真实数据量证据前成本高、一致性复杂。
- 按 ticket 短缓存预览授权结果：会破坏实时授权与失权即时拒绝。
- 删除对象存储 I/O 前后的复验 `readable()`/`authorize()`：这是防止 TOCTOU 的权限保护，只能去掉 I/O 前的重复调用，保留 I/O 后的实时复验。
- 把所有列表统一改游标分页、把导出改异步任务或 worker_thread 作为第一步：先做已证实的低风险改动。
- 多副本 60 秒任务 leader 选举：当前 `skipDuplicates` 幂等入队已足够。

---

## 逐项核对记录（2026-12-17）

已按当前源码逐项复核，以下条目核心事实与证据链均成立：

| 编号 | 核对结论 | 备注 |
| --- | --- | --- |
| P0-1 | 通过 | 导出内存、Nginx 15s 超时与 `proxy_next_upstream` 重试风险均有代码/配置依据 |
| P0-2 | 通过 | 单字/符号走 `LIKE`，全文结果与计数两次执行 `${source}`，`includeTotal` 未在 controller 暴露 |
| P0-3 | 通过 | 单页 3 个 heavy 查询、`RepeatableRead` + 15s、`access.project` 走单条 `readProject` |
| P0-4 | 通过 | 连接池参数、只读事务包裹位置、健康检查现状与 Compose 重启行为均已核实 |
| P0-5 | 通过 | 迭代锁、需求快照重写、用例串行化、成员停用锁行属实；任务上限 8、工时上限 48 |
| P0-6 | 通过 | 事务数、单条 `readProject` 鉴权、资源树全列加载、I/O 后复验均属实；SQL 数为估算区间 |
| P0-7 | 通过 | tar.gz 整块解压、zip 成员缓冲、upload/read 槽位、预览资源 4 事务/1 次存储读均属实 |
| P1-1 | 通过 | 全文索引不覆盖编号/名称，同类 `contains` 还存在于导出、成员与模块搜索；工时为原生 `LIMIT/OFFSET` |
| P1-2 | 通过 | 轮询事务、提醒扫描已走 jobs、需求变更逐行入队、保留清理分批与缺失索引均核实 |
| P1-3 | 通过 | 普通 JWT 写路径 6 条、个人令牌约 8 条、重复调用 10～15 条鉴权 SQL；幂等大响应来源已核实 |
| P1-4 | 通过 | 6 个 `@CookieWrite()` 中 4 个有限流，进程内阈值 6/3，Nginx 无 `limit_req` |
| P2-1 | 通过（已修正行号） | `UNION ALL`、单表 recent、`myTasks` count 属实；窗口函数查询行号已更正为 `208,266,329,405` |
| P2-2 | 通过 | 健康检查与 job 日志、redact 配置、60 秒入队幂等性均属实 |
| P2-3 | 通过 | 5MiB 整块读取、主线程解析、无 heavy 预算/并发槽位；现有文件/行/节点/活跃用例上限均已核实（“200 条上限”即 `activeCasesPerRequirement = 200`） |

其他说明：

- `P0-6` 的“总 SQL 约 15～30 条”和 `P0-5` 的事务/锁数为按调用链估算的区间，不是逐条运行时统计，实际以慢查询日志和 profiling 为准。
- 清单中的“先测量再改 / 暂不引入”建议经复核仍成立，未发现需要新增的结构性优化方案。

---

## 落地建议

1. **先测量再改**：打开 MySQL 慢查询日志（含 `MAX_EXECUTION_TIME` 统计）、记录连接池等待/超时、Node 堆与事件循环延迟、Nginx 超时与 429/503 比例，确认真实热点与数据规模。
2. **按 P0 → P1 分批**：优先处理导出内存、搜索短词回退与重复计数、总览并发/聚合、连接池与只读事务占用、热点锁与 developer 上下文扇出；每批改动后跑受影响模块的集成测试与压测对比。
3. **每项写明验收指标**：P95 延迟、单请求 SQL 数、事务/锁持有时间、堆峰值、OOM/503 次数、并发上限等，避免只改代码不看效果。
4. **保持现有行为与契约**：优化 SQL/事务/缓存时不得破坏幂等语义、权限边界（含 I/O 后实时复验）、版本冲突、来源快照和开发者 REST 契约；相关改动以现有集成测试为回归基准。
