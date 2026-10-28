# 后端工具评估（spec r10 / design r4）

- 评估日期：2026-10-28
- 评估输入：spec r10、design r4、tech-selection.md、qiniu-integration.md、ai-prompts.md、state-review.md
- 结论：**不引入 Redis、FastAPI、消息队列、独立搜索引擎或独立 AI 服务**。保留 NestJS 11 + Fastify 5 + MySQL 8.4 + Prisma 6 + 七牛 Kodo + Nginx；仅新增少量普通依赖。

## 1. 结论摘要

| 候选 | 结论 | 原因 |
| --- | --- | --- |
| Redis | **v1 不需要** | 无会话存储、无队列、无实时推送、无跨实例缓存强需求；登录限流、任务锁、定时任务均可用 MySQL |
| FastAPI / Python 服务 | **不需要** | 三项 AI 能力都是 OpenAI 兼容 HTTP 调用；NestJS 可直接完成提示词注入、校验、用量与配额。新增 Python 会重复认证、租户、数据库和部署 |
| 消息队列（BullMQ/Kafka） | **不需要** | AI 调用同步 60s 超时；提醒、清理、重试是低频 DB 任务；通知在业务提交时同步生成 |
| Elasticsearch/Meilisearch | **不需要** | 中文搜索用 MySQL FULLTEXT ngram；如压测不达标，先加摘要表/索引，再评估 |
| 独立 AI 服务 | **不需要** | 无 RAG、无工具执行、无多 Agent；三套固定提示词 + 结构化输出校验即可 |
| 本地文件/S3/MinIO | **不需要** | v1 明确使用七牛私有空间，后端代理上传/读取 |
| 新增小依赖 | **需要少量** | 七牛 SDK（已选）、`@fastify/multipart`（已选）、`file-type`、`@nestjs/schedule`、可选 `csv-stringify` |

## 2. 功能到后端的映射

| 产品能力 | 后端实现 | 是否需要新工具 |
| --- | --- | --- |
| 登录、刷新令牌、邀请、账号恢复 | JWT access 15m + refresh 7d 轮换，refresh/邀请/恢复令牌哈希存 MySQL；Argon2id | 否 |
| 多租户与权限 | access token 内 tenantId；每次请求/提交重验租户、成员资格、项目权；Prisma 扩展 + 显式条件 | 否 |
| 项目/需求/任务/迭代 | MySQL 表 + Prisma 事务；固定状态转换表在代码中实现 | 否 |
| 保存冲突（B-10） | 每张可编辑表加 `version`，更新 `WHERE version = ?`；冲突返回 409 | 否（schema 设计） |
| 状态原子/幂等 | MySQL 事务 + 行锁；请求幂等键表 | 否（schema 设计） |
| 迭代关闭快照 | `IterationCloseSnapshot` 存不可变 JSON + 关键列；当前归属分离 | 否 |
| 燃尽/范围变化 | `TaskStatusHistory` + 迭代范围事件表；按实际执行区段计算 | 否 |
| 工时日上限/并发 | `TimeEntryDailyTotal`（租户+成员+日期）行锁，事务内更新；跨项目合计 | 否（schema 设计） |
| 工时报表/仪表盘 | MySQL 聚合查询 + 组合索引；必要时加项目/成员日汇总表 | 否 |
| 搜索 | MySQL FULLTEXT ngram + LIKE 兜底；按 tenant/项目权限过滤 | 否；需原生 SQL 迁移与 MySQL ngram 配置 |
| 通知 | 业务提交后同步写入；唯一键去重；站内查询/已读 | 否 |
| 截止提醒/临时文件清理/七牛删除重试/审计清理 | MySQL 任务表 + `SELECT ... FOR UPDATE SKIP LOCKED`；`@nestjs/schedule` 触发 | 新增 `@nestjs/schedule`（或自建定时器） |
| 登录限流 | Nginx `limit_req` + MySQL 登录失败计数（低流量） | 否 |
| AI 拆解/周报/风险 | `openai` SDK，可配 Base URL；超时 60s、重试 1 次、结构化输出校验、token 记录 | 否 |
| AI 提示词/配置/配额 | 默认模板在代码；租户自定义在 MySQL；变量白名单 + 服务端注入 | 否 |
| AI 周报请求回查 | `AiRequest` 表记录 requestId/状态/结果/用量；唯一约束幂等 | 否（schema 设计） |
| 附件与内嵌图片 | `@fastify/multipart` 流式接收 → `qiniu` SDK 上传；`file-type` 校验真实类型；后端代理读取 | 新增 `file-type` |
| 七牛删除/补偿 | 附件状态 + 删除重试任务表；逻辑删除立即拒绝读取 | 否 |
| CSV 导出 | 流式生成 CSV；可选 `csv-stringify`，并处理公式注入 | 可选新增 |
| 健康检查/日志 | `/health/live`、`/health/ready`；pino 结构化日志 | 否 |
| 多实例 | 无状态；共享 MySQL 与七牛；DB 锁任务；Nginx 负载均衡 | 否 |
| 测试 | Jest + Supertest + Testcontainers MySQL；七牛/模型用桩或联调环境 | 否 |

## 3. Redis 逐项判断

| 潜在用途 | v1 是否需要 | 替代方案 | 说明 |
| --- | --- | --- | --- |
| 会话存储 | 否 | JWT access + refresh 哈希存 MySQL | 服务无状态，多实例不依赖粘性会话 |
| 刷新令牌撤销 | 否 | RefreshToken 表 + 用户 tokenVersion | 改密/恢复/停用后旧会话失效 |
| 登录限流 | 否 | Nginx `limit_req` + MySQL 失败计数 | 300 人规模，数据库计数足够 |
| 通用 API 限流 | 否 | Nginx 边缘限流 | 粗粒度保护即可；精确配额在业务层用 DB |
| 租户/权限缓存 | 否 | 每请求 DB 查询；可选进程内短 TTL 缓存 + 版本号 | 授权不能只依赖缓存；配置变更低频 |
| 仪表盘/报表缓存 | 否 | 组合索引 + 汇总表 | 先压测；不达标先加 MySQL 汇总表 |
| 分布式锁 | 否 | MySQL 行锁 / `GET_LOCK` / `SKIP LOCKED` | 任务粒度小、频率低 |
| 定时任务队列 | 否 | DB 任务表 + `SKIP LOCKED` | 提醒、清理、重试均为低频 |
| AI 调用队列 | 否 | 同步调用 + 60s 超时 + 重试 1 次 | 周报请求可回查，不需要后台队列 |
| 通知广播/实时推送 | 否 | 站内轮询 + DB 通知表 | v1 无 WebSocket/实时协同 |
| AI 流式输出（v1.1） | 否 | SSE，连接停留在单个副本 | Nginx 关闭缓冲即可，无需 Redis pub/sub |
| 搜索结果缓存 | 否 | MySQL FULLTEXT | 如压测不达标再评估 |

**结论**：v1 不需要 Redis。只有出现以下证据再引入：压测显示 DB 热点无法用索引/汇总表解决；新增实时协同或 WebSocket；新增邮件/IM 大批量推送；AI 改为长任务后台队列。

## 4. FastAPI 判断

**不需要。** 理由：

1. 三项 AI 能力都是 OpenAI 兼容 HTTP 调用，NestJS 的 `openai` SDK 可直接完成，不需要 Python 运行时。
2. 提示词模板、变量白名单、结构化输出校验、token 用量与配额都是普通业务逻辑，NestJS + Zod 足够。
3. 新增 FastAPI 会重复实现认证、租户隔离、权限、数据库访问、审计、日志与部署，形成两套后端和两套安全边界。
4. 当前没有 RAG、向量检索、OCR、本地模型推理等 Python 独占能力；知识库问答明确不在 v1。

**何时才考虑**：未来需要 Python 独占的向量检索/OCR/本地推理时，新增一个内部 AI 服务，由 NestJS 调用；不要让 FastAPI 承担主业务后端。

## 5. 需要补齐的 schema 与配置（不是新工具）

| 项 | 作用 |
| --- | --- |
| `version` 列 | 需求/任务/迭代/工时/AI 配置的保存冲突检测（B-10） |
| `IdempotencyKey` / `AiRequest` | 周报回查、重复提交、AI 尝试记录与幂等 |
| `TimeEntryDailyTotal` | 跨项目日上限并发控制和报表加速 |
| `TaskStatusHistory` + 迭代范围事件 | 燃尽图按实际执行区段计算 |
| `IterationCloseSnapshot` | 关闭快照不可变，与当前归属分离 |
| `AttachmentReference` | 文档与附件多引用，保护在用图片 |
| DB 任务表 + 任务执行记录 | 提醒、清理、七牛删除重试、审计清理 |
| FULLTEXT ngram 索引 | 中文搜索；Prisma 不支持时用原生迁移 |
| MySQL 配置 | `ngram_token_size`、`READ-COMMITTED`（配合 `SKIP LOCKED`） |
| Nginx 配置 | `client_max_body_size` ≥ 21m、AI 读超时、SSE 关闭缓冲、边缘限流 |
| 七牛配置 | 私有 Bucket、HTTPS 私有域名、服务端 AK/SK、出口网络 |

## 6. 风险与验证重点

1. **FULLTEXT 中文搜索**：20 万任务 + 评论 + 租户/项目过滤，需压测；不达标先加索引/摘要表，不直接上搜索引擎。
2. **20MB 上传**：NestJS 流式转发七牛，避免整文件驻留内存；Nginx body size、超时、并发要一起验。
3. **七牛代理读取**：每次请求鉴权 + 取流，延迟高于直链；需要超时、重试与断网降级。
4. **DB 任务锁**：多副本 `SKIP LOCKED` + 幂等键；避免重复提醒/重复删除。
5. **聚合性能**：100 万工时、20 万任务的仪表盘/报表，先组合索引，再考虑汇总表。
6. **AI 同步调用**：60s 超时与 Nginx 超时匹配；客户端要有处理中/失败/回查。
7. **保存冲突**：所有可编辑对象统一版本列，不能只覆盖部分表。
8. **文件内容校验**：`file-type` 读取真实字节，不能只信扩展名/Content-Type；Office 文件需识别 ZIP 容器。
9. **CSV 注入**：导出单元格以 `= + - @` 开头时转义，避免 Excel 公式执行。

## 7. 建议

- 继续使用 NestJS + MySQL + 七牛 + Nginx，不引入 Redis/FastAPI。
- 新增依赖：`file-type`、`@nestjs/schedule`；`csv-stringify` 可选。
- 保留已选：`qiniu`、`@fastify/multipart`、`openai`、`@fastify/rate-limit`、`@fastify/helmet`、`@fastify/cookie`、`@fastify/csrf-protection`。
- 在 architecture.md 中把第 5 节的 schema/配置写成契约，再开始 Plan。
- 先按 NFR-005 压测；只有实测证明 MySQL 方案不足时才评估 Redis/搜索引擎。

