# 后端工具评估（spec r14 / design r6）

- 评估日期：2026-10-28
- 修订：r5；保留通知原子提交、任务恢复、文件识别和 AI 重试边界；SRC-025 同步需求迭代归属与范围事件；SRC-023 同步 NestJS 12/ESM/Vitest 5。框架基础依赖已安装并有最小检查，业务依赖、数据库和云验收尚未完成；见 [版本同步记录](changes/runtime-baseline.md)。
- 评估输入：spec r14、design r6、data-model r6、tech-selection.md、qiniu-integration.md、ai-prompts.md、state-review.md
- 结论：**不引入 Redis、FastAPI、消息队列、独立搜索引擎或独立 AI 服务**。框架按用户要求更新为 NestJS 12 + 配套 Fastify 5；MySQL 8.4 + Prisma 6 + 七牛 Kodo + Nginx 业务接入选型保留，当前实施见 [初始化记录](changes/framework-bootstrap.md)。

## 1. 结论摘要

| 候选 | 结论 | 原因 |
| --- | --- | --- |
| Redis | **v1 不需要** | 会话撤销、低频任务与限流状态可存 MySQL；暂无跨实例缓存或外部队列需求 |
| FastAPI / Python 服务 | **不需要** | 三项 AI 能力都是 OpenAI 兼容 HTTP 调用；NestJS 可直接完成提示词注入、校验、用量与配额。新增 Python 会重复认证、租户、数据库和部署 |
| 消息队列（BullMQ/Kafka） | **不需要** | AI 每次尝试最多 60s、最多重试一次；提醒、清理、重试是低频 DB 任务；站内通知与业务数据同事务生成 |
| Elasticsearch/Meilisearch | **不需要** | 中文搜索用 MySQL FULLTEXT ngram；如压测不达标，先加摘要表/索引，再评估 |
| 独立 AI 服务 | **不需要** | 无 RAG、无工具执行、无多 Agent；三套固定提示词 + 结构化输出校验即可 |
| 本地文件/S3/MinIO | **不需要** | v1 明确使用七牛私有空间，后端代理上传/读取 |
| 新增小依赖 | **需要少量** | 七牛 SDK（已选）、`@fastify/multipart`（已选）、`file-type`、`@nestjs/schedule`、可选 `csv-stringify` |

## 2. 功能到后端的映射

| 产品能力 | 后端实现 | 是否需要新工具 |
| --- | --- | --- |
| 登录、刷新令牌、邀请、账号恢复 | JWT access 15m + refresh 7d 轮换，refresh/邀请/恢复令牌哈希存 MySQL；Argon2id | 否 |
| 多租户与权限 | access token 内 tenantId；每次请求/提交重验租户、成员资格、项目权；Prisma 扩展 + 显式条件 | 否 |
| 项目/需求/任务/迭代 | MySQL 表 + Prisma 事务；固定状态转换表在代码中实现；需求带可空当前迭代 | 否 |
| 保存冲突（B-10） | 每张可编辑表加 `version`，更新 `WHERE version = ?`；冲突返回 409 | 否（schema 设计） |
| 状态原子/幂等 | MySQL 事务 + 行锁；请求幂等键表 | 否（schema 设计） |
| 迭代关闭快照 | `IterationCloseSnapshot` 存不可变 JSON + 关键列（含需求/任务计数）；当前归属分离 | 否 |
| 燃尽/范围变化 | `TaskStatusHistory` + 迭代范围事件表（object_type=task/requirement）；燃尽只消费 task 事件，需求完成率另算 | 否 |
| 工时日上限/并发 | `TimeEntryDailyTotal`（租户+成员+日期）行锁，事务内更新；跨项目合计 | 否（schema 设计） |
| 工时报表/仪表盘 | MySQL 聚合查询 + 组合索引；必要时加项目/成员日汇总表 | 否 |
| 搜索 | MySQL FULLTEXT ngram + LIKE 兜底；按 tenant/项目权限过滤 | 否；需原生 SQL 迁移与 MySQL ngram 配置 |
| 通知 | 业务数据、状态事件、必要审计与通知记录同一短事务提交；唯一键去重；站内查询/已读 | 否 |
| 截止提醒/临时文件清理/七牛删除重试/审计清理 | MySQL 任务表短事务领取 + 到期回收 + 执行标识条件更新；`@nestjs/schedule` 触发 | 新增 `@nestjs/schedule`；不并行维护另一套定时器 |
| 登录限流 | Nginx `limit_req` + MySQL 登录失败计数（低流量） | 否 |
| AI 拆解/周报/风险 | `openai` SDK，可配 Base URL；SDK `maxRetries: 0`，业务层最多重试一次、逐次记用量；时间预算见第 8 节 | 否 |
| AI 提示词/配置/配额 | 默认模板在代码；租户自定义在 MySQL；变量白名单 + 服务端注入 | 否 |
| AI 周报请求回查 | `AiRequest` 记录作用域、请求摘要、固定截止时间、状态；报告仅由 weekly_reports.ai_request_id 唯一关联并反查；唯一约束幂等，过期失败不自动续跑 | 否（schema 设计） |
| 附件与内嵌图片 | `@fastify/multipart` 流式接收 → 按文件类型校验 → `qiniu` SDK 上传；`file-type` 仅辅助二进制签名识别；后端代理读取 | 新增 `file-type`；文本/Office 校验见第 8 节 |
| 七牛删除/补偿 | 附件状态 + 删除重试任务表；逻辑删除立即拒绝读取 | 否 |
| CSV 导出 | 流式生成 CSV；可选 `csv-stringify`，并处理公式注入 | 可选新增 |
| 健康检查/日志 | `/health/live`、`/health/ready`；pino 结构化日志 | 否 |
| 多实例 | 无状态；共享 MySQL 与七牛；DB 锁任务；Nginx 负载均衡 | 否 |
| 测试 | ESM/Vitest 5 + Fastify inject；持久化阶段接 MySQL 容器，七牛/模型用桩或联调环境 | 否 |

## 3. Redis 逐项判断

| 潜在用途 | v1 是否需要 | 替代方案 | 说明 |
| --- | --- | --- | --- |
| 会话存储 | 否 | JWT access + refresh 哈希存 MySQL | 服务无状态，多实例不依赖粘性会话 |
| 刷新令牌撤销 | 否 | RefreshToken 表 + 用户 tokenVersion | 改密/恢复/停用后旧会话失效 |
| 登录限流 | 否 | Nginx `limit_req` + MySQL 失败计数 | 300 人规模，数据库计数足够 |
| 通用 API 限流 | 否 | Nginx 边缘限流 | 粗粒度保护即可；精确配额在业务层用 DB |
| 租户/权限缓存 | 否 | 每请求及提交前查当前 DB 状态 | v1 不缓存授权结论，避免撤权后短 TTL 继续放行 |
| 仪表盘/报表缓存 | 否 | 组合索引 + 汇总表 | 先压测；不达标先加 MySQL 汇总表 |
| 分布式锁 | 否 | 短事务行锁；任务领取用 `SKIP LOCKED` + 持久执行标识 | 不默认使用依赖连接生命周期的 `GET_LOCK` |
| 定时任务队列 | 否 | DB 任务表 + `SKIP LOCKED` + 执行到期回收 | 提醒、清理、重试均为低频；外部调用在事务外 |
| AI 调用队列 | 否 | 同步调用、每次尝试最多 60s、最多重试一次 | 周报有固定截止时间及回查；不自动续跑 |
| 通知广播/实时推送 | 否 | 站内轮询 + DB 通知表 | v1 无 WebSocket/实时协同 |
| AI 流式输出（v1.1） | 否 | SSE，连接停留在单个副本 | Nginx 关闭缓冲即可，无需 Redis pub/sub |
| 搜索结果缓存 | 否 | MySQL FULLTEXT | 如压测不达标再评估 |

**结论**：v1 不需要 Redis。只有出现以下证据再引入：压测显示 DB 热点无法用索引/汇总表解决；新增实时协同或 WebSocket；新增邮件/IM 大批量推送；AI 改为长任务后台队列。

## 4. FastAPI 判断

**不需要。** 理由：

1. 三项 AI 能力都是 OpenAI 兼容 HTTP 调用，NestJS 的 `openai` SDK 可直接完成，不需要 Python 运行时。
2. 提示词模板、变量白名单、结构化输出校验、token 用量与配额都是普通业务逻辑，NestJS + Zod 足够。
3. 新增 FastAPI 会重复实现认证、租户隔离、权限、数据库访问、审计、日志与部署，形成两套后端和两套安全边界。
4. 当前没有 RAG、向量检索、OCR、本地模型推理等需求；这些能力也不天然要求 Python，知识库问答明确不在 v1。

**何时才考虑**：未来确有只能或明显更适合使用 Python 的库/运行环境时，再评估内部 AI 服务，由 NestJS 调用；不要仅因增加 AI 能力就拆分后端。

## 5. 需要补齐的 schema 与配置（不是新工具）

下列是能力所需的数据职责，逻辑结构候选见 [数据模型](data-model.md)，审查差异见 [数据模型评审](data-model-review.md)。除已明确的业务不变量外，不在此冻结全部表名或预建性能汇总表；由架构按当前用例确定最少结构。

| 项 | 作用 |
| --- | --- |
| `version` 列 | 需求/任务/迭代/工时/AI 配置的保存冲突检测（B-10） |
| `IdempotencyKey` / `AiRequest` | 周报回查、重复提交、AI 尝试记录与幂等 |
| `TimeEntryDailyTotal` | 跨项目日上限并发控制和报表加速 |
| `TaskStatusHistory` + 迭代范围事件 | 燃尽图按实际执行区段计算；需求范围事件只用于需求完成率 |
| `IterationCloseSnapshot` | 关闭快照不可变，与当前归属分离 |
| `AttachmentReference` | 文档与附件多引用，保护在用图片 |
| DB 任务表与执行信息 | 提醒、清理、七牛删除重试、审计清理；状态、执行标识、到期时间、次数与错误必需，执行过程用 jobId/runToken/attemptNo 脱敏结构化日志，v1不建独立执行历史表 |
| FULLTEXT ngram 索引 | 中文搜索；Prisma 不支持时用原生迁移 |
| MySQL 配置 | 验证 `ngram_token_size`；不因 `SKIP LOCKED` 全局改隔离级别，必要时单独评估任务领取事务的隔离级别及索引 |
| Nginx 配置 | `client_max_body_size` ≥ 21m 并验证 multipart 总开销；AI 超时见第 8 节，边缘限流；SSE 缓冲设置留至 v1.1 |
| 七牛配置 | 私有 Bucket、HTTPS 私有域名、服务端 AK/SK、出口网络 |

## 6. 风险与验证重点

1. **FULLTEXT 中文搜索**：20 万任务 + 评论 + 租户/项目过滤，需压测；不达标先加索引/摘要表，不直接上搜索引擎。
2. **20MB 上传**：NestJS 流式转发七牛，避免整文件驻留内存；Nginx body size、超时、并发要一起验。
3. **七牛代理读取**：每次请求鉴权 + 取流，设置超时；已向浏览器输出字节后不得从头重试拼接内容；失败保留页面/草稿并明确不可用，不切到公开地址或本地存储。
4. **DB 任务锁**：验证双副本领取、进程退出、执行到期、旧执行者迟到和幂等清理；不能把持有行锁跨网络调用当作任务恢复机制。
5. **聚合性能**：100 万工时、20 万任务的仪表盘/报表，先组合索引，再考虑汇总表。
6. **AI 同步调用**：验证单次尝试与含重试的总时间预算；周报回查遇进程中断须转明确失败，迟到结果不得落库；客户端区分结果未知和明确失败。
7. **保存冲突**：所有可编辑对象统一版本列，不能只覆盖部分表。
8. **文件内容校验**：覆盖四类图片、PDF、旧版/新版 Office、TXT/MD/CSV 的正常与伪装样本；检测失败不一律放行或把所有文本拒绝，ZIP 不能仅改扩展名就当 Office。
9. **CSV 注入**：导出单元格以 `= + - @` 开头时转义，避免 Excel 公式执行。

### 本轮性能收口（SRC-026）

具体锁模式、原子批量SQL、结果/count查询计划、进程及租户资源上限和混合负载按 [架构 §4.4](architecture.md#44-必须落实的性能边界src-026)。仅补必需约束，保留MySQL协调与原技术栈；不新增队列、Redis或通用限流/缓存平台。预算表为首次验证起点，尚未实现配置/业务依赖或运行验收。

## 7. 建议

- 继续使用 NestJS + MySQL + 七牛 + Nginx，不引入 Redis/FastAPI。
- 新增依赖：`file-type`、`@nestjs/schedule`；`csv-stringify` 可选。
- 保留已选：`qiniu`、`@fastify/multipart`、`openai`、`@fastify/rate-limit`、`@fastify/helmet`、`@fastify/cookie`、`@fastify/csrf-protection`。
- 在 architecture.md 中把第 5 节的 schema/配置写成契约，再开始 Plan。
- 先按 NFR-005 压测；只有实测证明 MySQL 方案不足时才评估 Redis/搜索引擎。

## 8. 最小执行约束（本轮修正）

### 通知与数据库任务

- 站内通知没有外部投递步骤：业务变更、真实事件、通知及必要审计在一个事务提交；通知唯一键绑定真实事件与接收人。事务失败整体回滚，重放不重复通知，无需额外 outbox 或消息中间件。
- 任务 `pending → running`：短事务以 `FOR UPDATE SKIP LOCKED` 领取到期任务，写执行标识 `run_token`、固定 `lease_expires_at` 与尝试次数后提交；外部调用在事务外。任务参数带业务作用域，执行时重验资格/状态。
- 完成、失败或重试更新必须匹配 `id + running + run_token` 且执行权未到期。到期任务按次数上限转回 pending 或终止失败；下次领取更换标识，旧执行者迟到不得覆盖新状态。外部删除可重复发生，必须按对象 Key 幂等；截止提醒事务内重验当前负责人/截止日期并按 B-11 去重。按至少一次执行设计，不承诺外部动作恰好一次。
- 不在 AI/七牛调用期间持有数据库事务；任务执行需有明确超时。`SKIP LOCKED` 用于竞争领取，不代替持久执行状态；v1 不默认引入 `GET_LOCK` 或全局修改隔离级别。

### AI 超时、尝试与回查

- 显式关闭 SDK 内部自动重试（`maxRetries: 0`）；业务层仅对可重试的临时连接/限流/上游服务故障最多重试一次。认证、参数、权限和输出结构错误直接失败，不换模型或提供商。每次实际发送前登记 attempt，结束或中断结算实际/保守估算用量，汇总幂等更新。
- 提供商配置的超时 `T` 按规格为正整数秒、最大 60 秒，映射至 SDK 毫秒；每次尝试不超过 T。一次操作固定总预算 `2×T + 5 秒`（最多 125 秒，含退避与收尾），退避最多 1 秒；后续尝试受剩余预算约束，不重新延长截止时间。AI 路由 Nginx 等待建议 135 秒、前端 140 秒，另以实际链路验证；普通 API 不统一放宽。
- 周报请求持久保存 tenant/project/发起人、原始参数摘要及固定 `deadline_at`，同键不同参数返回冲突；重复键先回查原请求，不因源数据变化自动发起另一供应商调用。请求成功、weekly_reports.ai_request_id 唯一关联与完成通知同事务提交，条件必须仍为未过期的 processing 且通过最新权限/开关/归档检查。
- 超期 processing 在回查或定时清理时以条件更新转 failed；权限/开关失效转 invalid。终态不被迟到响应改回成功，已发生用量仍结算。刷新/离页不发新周报请求，明确失败后用户手动新建请求；重启不自动续跑模型。拆解/建议仍为临时结果，无需新增持久草稿或任务中心。

### 文件检测

- `file-type` 只作二进制签名识别，不能证明文件完整或安全。图片/PDF 做签名与格式一致性检查；DOCX/XLSX/PPTX 检查对应 Office 容器标识并限制扫描开销，不把任意 ZIP 放行；DOC/XLS/PPT 按旧版容器及类型区分处理。
- TXT/MD/CSV 单独验证文本编码和内容是否为文本，结合扩展名白名单及已识别的危险二进制拒绝规则；不能仅信 MIME，也不能把库返回 undefined 当作合法文本证明。文本文件不要求存在二进制魔数。
- 全部文件限制实际字节数、并发与检测时间；有限缓冲/流式检测不丢失上传前缀，异常与取消均清理。普通文件强制附件下载、禁止嗅探；仅渲染已授权的四类内嵌图片。ESM/构建与已选 Node/Nest 配置兼容性在初始化验证。

官方核对：[MySQL 8.4 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)、[事务隔离](https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html)、[OpenAI Node SDK v5 重试与超时](https://github.com/openai/openai-node/blob/v5.0.0/README.md#retries)、[file-type 能力边界](https://github.com/sindresorhus/file-type#readme)。以上为文档与实现要求核对，不代表已通过真实服务验证。


### 本次结构收口

对齐 [data-model r6](data-model.md) 与 [architecture r6](architecture.md)，共35张逻辑表。开始/重开/关闭迭代统一先锁项目行，再锁定当前读 active 状态，不设额外守卫表；关闭快照同事务单向设置 tasks/requirements.has_close_snapshot、移出该迭代内未完成需求及全部执行态任务（含无需求任务），任务工时FK用RESTRICT；曾入快照需求禁止物理删除。需求移动按 project→iteration→requirement→task 顺序加锁，未完成任务跟随，终态需求须先重开；任务/需求重开同样按此锁序重验并按 spec B-05 对齐当前归属，写真实范围事件与审计，不改变关联任务状态或旧快照；幂等scope用≤40位固定操作码，摘要覆盖真实资源路径/方法/参数/版本；账号规范化见spec B-02。模板自定义状态从可空覆盖派生。成功jobs默认7天清理，未解决failed保留；不扩展任务管理产品。当前只核对文档，真实并发/迁移验收仍待实现。
