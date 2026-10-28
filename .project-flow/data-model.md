# AIFlow 数据模型与表结构（v1）

- 基线：spec r10（REQ-001～REQ-017、B-01～B-11、AC-001～AC-100）、design r4、tech-selection.md
- 数据库：MySQL 8.4 LTS / InnoDB / utf8mb4；ORM：Prisma 6
- 目标：支撑固定权限、固定状态、迭代关闭快照、工时日上限、七牛稳定引用、AI 请求回查与幂等，不引入 Redis/队列
- 说明：本文是逻辑表结构；最终以 `server/prisma/schema.prisma` 与迁移文件为准。未写真实凭据。

## 1. 通用约定

| 项 | 约定 |
| --- | --- |
| 主键 | `id CHAR(36)`，应用生成 UUIDv7，不暴露自增序列 |
| 租户隔离 | 所有租户业务表带 `tenant_id`，组合索引以 `tenant_id` 开头；平台级表不带 |
| 时间 | 事件时间 `DATETIME(3)` UTC；`work_date`、`due_date`、迭代计划日期为租户日历 `DATE` |
| 乐观锁 | 可编辑对象带 `version INT UNSIGNED NOT NULL DEFAULT 0`，更新 `WHERE version = ?` |
| 软删除 | 仅评论、附件、通知使用 `deleted_at`；需求/任务按 B-04 物理删除或取消，项目只归档 |
| 枚举 | 使用 `VARCHAR(32)` + 应用层枚举校验，避免 MySQL ENUM 迁移锁表；Prisma 侧用 enum 映射 |
| 金额/工时 | `DECIMAL(6,2)`；工时步长与日上限按租户设置校验 |
| JSON | 仅用于不可变快照、审计元数据、AI 统计快照；不把可查询业务字段塞进 JSON |
| 外键 | 关键关系建 FK；历史/审计保留优先 `RESTRICT` 或 `SET NULL`，删除由应用事务控制 |
| 搜索 | `requirements`、`tasks`、`comments` 建 FULLTEXT ngram 索引；Prisma 不支持时用原生迁移 |
| 分区 | v1 不分区；`time_entries`、`ai_attempts`、`audit_logs` 数据量增大后再评估按月归档 |

## 2. 表清单

### A. 身份与租户

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `users` | 全局账号 | `email` 唯一；`username` 唯一；`platform_role`、`status` |
| `tenants` | 组织/租户 | `slug` 唯一；`owner_user_id`；`status` pending/active/disabled |
| `tenant_members` | 租户成员资格 | 唯一 `(tenant_id,user_id)`；`role` owner/admin/member；`status` active/disabled/removed |
| `invitations` | Owner/成员邀请 | `token_hash` 唯一；`type` owner/member；`status` pending/used/revoked/expired；`email`、`expires_at` |
| `refresh_tokens` | 刷新令牌轮换 | `token_hash` 唯一；`family_id`；`revoked_at`；`replaced_by_id` |
| `password_reset_tokens` | 全局账号恢复 | `token_hash` 唯一；`expires_at`、`used_at`、平台创建人 |
| `tenant_settings` | 租户设置（1:1） | 主键 `tenant_id`；时区、风险阈值、工时参数、工作制、通知默认、AI 总开关/配额 |
| `audit_logs` | 审计 | `(tenant_id,created_at)`、`(actor_user_id,created_at)`；平台日志 `tenant_id` 可空 |

### B. 项目与研发对象

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `projects` | 项目 | 唯一 `(tenant_id,key)`；`status` active/archived；`leader_id`；`version` |
| `project_members` | 项目成员 | 唯一 `(project_id,user_id)`；`role` leader/member；`status` active/removed |
| `requirements` | 需求 | `(tenant_id,project_id,status)`、`(tenant_id,project_id,assignee_id)`；`version` |
| `requirement_status_history` | 需求状态时间线 | `(tenant_id,requirement_id,created_at)` |
| `tasks` | 任务 | `(tenant_id,project_id,status)`、`(tenant_id,project_id,iteration_id)`、`(tenant_id,assignee_id,status)`、`(tenant_id,project_id,due_date)`；`version` |
| `task_status_history` | 任务状态事件 | `(tenant_id,task_id,created_at)`；燃尽/通知依据 |
| `iterations` | 迭代 | `(tenant_id,project_id,status)`；`version`；一项目最多一进行中由事务保证 |
| `iteration_close_snapshots` | 迭代关闭快照 | 唯一 `(iteration_id,closed_at)`？按“每次关闭一条”用 `(iteration_id, close_seq)`；JSON 不可变 |
| `iteration_scope_events` | 迭代范围变化 | `(tenant_id,iteration_id,effective_date)`；新增/移出/结转/重开 |
| `comments` | 需求/任务/迭代/评论附件 | `(tenant_id,document_type,document_id,created_at)`；软删除 |
| `mentions` | 评论 @ 成员 | 唯一 `(comment_id,mentioned_user_id)`；`(tenant_id,mentioned_user_id)` |

### C. 工时

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `time_entries` | 工时明细 | `(tenant_id,project_id,work_date)`、`(tenant_id,user_id,work_date)`、`(tenant_id,task_id)`；`version` |
| `time_entry_daily_totals` | 成员日合计/并发控制 | 唯一 `(tenant_id,user_id,work_date)`；`version` |

### D. 文件

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `attachments` | 七牛对象元数据 | `(tenant_id,project_id)`、`(tenant_id,uploader_id,status)`、`storage_key` 唯一；`status` temp/active/deleted |
| `attachment_references` | 文档→附件多引用 | 唯一 `(attachment_id,document_type,document_id)`；`(tenant_id,project_id,document_type,document_id)` |

### E. 通知

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `notifications` | 站内通知 | `(tenant_id,user_id,read_at,created_at)`；唯一 `(tenant_id,user_id,dedupe_key)`；源对象失权时返回占位 |
| `notification_preferences` | 个人通知偏好 | 唯一 `(tenant_id,user_id,type)`；组织默认只初始化未设置者 |

### F. 报告与 AI

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `weekly_reports` | 周报历史 | `(tenant_id,project_id,generated_at)`；`request_id` 唯一；`stats_json` 保存当次口径 |
| `ai_providers` | 租户 AI 提供商 | `(tenant_id,enabled)`；`api_key_ciphertext/iv/tag/key_version`；`version` |
| `ai_feature_configs` | 三能力配置 | 唯一 `(tenant_id,feature)`；`provider_id`、`model`、`prompt_template`、`custom_prompt`、`version` |
| `ai_requests` | 一次用户生成/回查 | 唯一 `(tenant_id,user_id,feature,request_key)`；`status` processing/success/failed/invalid |
| `ai_attempts` | 每次供应商尝试 | `(tenant_id,created_at)`、`(ai_request_id)`；token/估算/错误/延迟 |
| `ai_usage_monthly` | 月度用量汇总/配额 | 唯一 `(tenant_id,month,feature)`；call/attempt/success/token 汇总 |

### G. 基础设施

| 表 | 作用 | 关键约束/索引 |
| --- | --- | --- |
| `jobs` | DB 任务队列（提醒/清理/重试） | `(status,run_at)`；`dedupe_key` 唯一；`locked_by/locked_at` |
| `job_runs` | 任务执行记录 | `(job_id,started_at)`；失败原因 |
| `idempotency_keys` | 业务幂等 | 唯一 `(tenant_id,user_id,scope,key)`；`request_hash`、`expires_at` |

## 3. 关键不变量

1. `tenants.owner_user_id` 对应唯一 owner 成员；`projects.leader_id` 必须在该项目成员中；同一项目最多一个进行中迭代。MySQL 无部分唯一索引，应用事务 + 行锁保证，并加一致性测试；如需数据库兜底，可用生成列唯一索引。
2. 所有租户业务查询必须带 `tenant_id`；平台管理员查询不含业务表。
3. `version` 在需求/任务/迭代/工时/项目/租户设置/AI 配置更新时递增；旧版本提交返回 409。
4. 工时写入在同一事务内锁定 `time_entry_daily_totals(tenant_id,user_id,work_date)`，校验当前租户跨项目日合计；跨租户不汇总。
5. 迭代关闭先写 `iteration_close_snapshots`，再把剩余执行态任务 `iteration_id` 置空；快照不回写。
6. 附件内容只在七牛；Markdown 只保存稳定附件引用（如 `aiflow-attachment:<id>`），不保存七牛签名 URL。
7. `attachment_references` 有引用时附件不可删除；临时附件超保护期且无引用才进入清理。
8. AI 请求按 `request_key` 幂等；每次供应商尝试写 `ai_attempts`，月度汇总写 `ai_usage_monthly`；配额在调用前检查，在途可超出。
9. 通知按 `dedupe_key` 唯一；源对象删除/失权时读取返回占位，不展示旧摘要。
10. 审计只记录关键动作；状态时间线与审计分离，不用审计替代业务历史。

## 4. 身份与租户表

### 4.1 users

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK，UUIDv7 |
| email | VARCHAR(255) | NOT NULL，唯一；邀请绑定使用 |
| username | VARCHAR(64) | NOT NULL，唯一；登录名 |
| password_hash | VARCHAR(255) | NOT NULL，Argon2id |
| display_name | VARCHAR(100) | NOT NULL |
| avatar_url | VARCHAR(500) | NULL；v1 可仅用首字母头像 |
| platform_role | VARCHAR(20) | NOT NULL DEFAULT 'none'；none/platform_admin |
| status | VARCHAR(20) | NOT NULL DEFAULT 'active'；active/disabled |
| token_version | INT UNSIGNED | NOT NULL DEFAULT 0；改密/恢复/停用递增，使旧 token 失效 |
| last_login_at | DATETIME(3) | NULL |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`uk_users_email(email)`、`uk_users_username(username)`、`idx_users_status(status)`。

### 4.2 tenants

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| name | VARCHAR(120) | NOT NULL |
| slug | VARCHAR(64) | NOT NULL，唯一；组织标识 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'pending'；pending/active/disabled |
| owner_user_id | CHAR(36) | NOT NULL；唯一 Owner，须为 owner 成员 |
| created_at / updated_at | DATETIME(3) | NOT NULL |
| activated_at | DATETIME(3) | NULL |
| disabled_at / disabled_by | DATETIME(3) / CHAR(36) | NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |

索引：`uk_tenants_slug(slug)`、`idx_tenants_status(status)`、`idx_tenants_owner(owner_user_id)`。

### 4.3 tenant_members

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL，FK tenants |
| user_id | CHAR(36) | NOT NULL，FK users |
| role | VARCHAR(20) | NOT NULL；owner/admin/member |
| status | VARCHAR(20) | NOT NULL DEFAULT 'active'；active/disabled/removed |
| joined_at | DATETIME(3) | NOT NULL |
| removed_at | DATETIME(3) | NULL |
| updated_at | DATETIME(3) | NOT NULL |

约束：`uk_tenant_members(tenant_id,user_id)`；索引 `idx_tm_user(user_id)`、`idx_tm_tenant_status(tenant_id,status)`。
说明：owner 行必须与 `tenants.owner_user_id` 一致；Owner 转让在同一事务更新两处。

### 4.4 invitations

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL，FK tenants |
| type | VARCHAR(20) | NOT NULL；owner/member |
| email | VARCHAR(255) | NOT NULL；绑定邮箱 |
| token_hash | CHAR(64) | NOT NULL，唯一；只存哈希 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'pending'；pending/used/revoked/expired |
| expires_at | DATETIME(3) | NOT NULL；7 天 |
| created_by | CHAR(36) | NOT NULL，平台管理员或租户管理员 |
| used_by | CHAR(36) | NULL |
| used_at | DATETIME(3) | NULL |
| revoked_at | DATETIME(3) | NULL |
| created_at | DATETIME(3) | NOT NULL |

索引：`uk_invitations_token(token_hash)`、`idx_invitations_tenant(tenant_id,status)`、`idx_invitations_email(email)`。
说明：重新生成 = 旧行 revoked + 新行；同一邮箱可有多条历史。

### 4.5 refresh_tokens

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| user_id | CHAR(36) | NOT NULL，FK users |
| token_hash | CHAR(64) | NOT NULL，唯一 |
| family_id | CHAR(36) | NOT NULL；轮换家族 |
| expires_at | DATETIME(3) | NOT NULL；7 天 |
| revoked_at | DATETIME(3) | NULL |
| replaced_by_id | CHAR(36) | NULL；轮换链 |
| user_agent | VARCHAR(255) | NULL |
| ip | VARCHAR(45) | NULL |
| created_at | DATETIME(3) | NOT NULL |

索引：`uk_refresh_token(token_hash)`、`idx_refresh_user(user_id,expires_at)`、`idx_refresh_family(family_id)`。
说明：重放已轮换 token 时撤销整个 family；改密/恢复/停用递增 `users.token_version`。

### 4.6 password_reset_tokens

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| user_id | CHAR(36) | NOT NULL，FK users |
| token_hash | CHAR(64) | NOT NULL，唯一 |
| expires_at | DATETIME(3) | NOT NULL；短时 |
| used_at | DATETIME(3) | NULL |
| created_by_platform_admin_id | CHAR(36) | NOT NULL；平台管理员 |
| created_at | DATETIME(3) | NOT NULL |

索引：`uk_reset_token(token_hash)`、`idx_reset_user(user_id,expires_at)`。
说明：只允许设置新密码，不创建业务会话；使用后 `users.token_version` 递增。

### 4.7 tenant_settings

| 字段 | 类型 | 默认/说明 |
| --- | --- | --- |
| tenant_id | CHAR(36) | PK，FK tenants |
| timezone | VARCHAR(64) | NOT NULL DEFAULT 'Asia/Shanghai' |
| risk_overload_task_count | INT UNSIGNED | 默认 5 |
| risk_overload_hours | DECIMAL(6,2) | 默认 40 |
| risk_due_soon_days | INT UNSIGNED | 默认 7 |
| risk_completion_threshold | DECIMAL(5,4) | 默认 0.8000 |
| risk_overtime_multiplier | DECIMAL(4,2) | 默认 1.20，须 > 1 |
| timesheet_step_hours | DECIMAL(4,2) | 默认 0.50 |
| timesheet_daily_max_hours | DECIMAL(5,2) | 默认 24.00 |
| timesheet_edit_window_days | INT UNSIGNED | 默认 7 |
| workdays | JSON | 默认 [1,2,3,4,5]；1=周一 |
| standard_daily_hours | DECIMAL(4,2) | 默认 8.00 |
| notification_defaults | JSON | 各通知类型默认开关 |
| ai_enabled | TINYINT(1) | 默认 0；组织 AI 总开关 |
| allow_time_aggregation_external | TINYINT(1) | 默认 0 |
| ai_monthly_quota | INT UNSIGNED | 默认 1000000；0 表示禁止新调用 |
| version | INT UNSIGNED | 默认 0 |
| updated_at | DATETIME(3) | NOT NULL |

说明：设置变更不追改已有工时/报告；当前报表按当前设置计算并标注口径。

### 4.8 audit_logs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NULL；平台日志为空 |
| actor_user_id | CHAR(36) | NULL；系统任务为空 |
| action | VARCHAR(64) | 如 task.delete、ai.config.update |
| object_type | VARCHAR(32) | requirement/task/iteration/attachment/tenant/... |
| object_id | CHAR(36) | NULL |
| result | VARCHAR(16) | success/failure |
| ip | VARCHAR(45) | NULL |
| user_agent | VARCHAR(255) | NULL |
| metadata | JSON | 不含密码、token、Key、签名地址、正文 |
| created_at | DATETIME(3) | NOT NULL |

索引：`idx_audit_tenant_time(tenant_id,created_at)`、`idx_audit_actor_time(actor_user_id,created_at)`、`idx_audit_action(action)`。
保留：默认 180 天，由 DB 任务清理；平台日志与租户日志同表，以 `tenant_id` 区分。

## 5. 项目、需求与任务表

### 5.1 projects

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL，FK tenants |
| key | VARCHAR(16) | NOT NULL；租户内唯一，如 AIF |
| name | VARCHAR(120) | NOT NULL |
| description | TEXT | NULL |
| status | VARCHAR(20) | NOT NULL DEFAULT 'active'；active/archived |
| leader_id | CHAR(36) | NOT NULL；须为项目成员 |
| start_date / end_date | DATE | NULL；结束不得早于开始 |
| archived_at / archived_by | DATETIME(3) / CHAR(36) | NULL |
| created_by | CHAR(36) | NOT NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

约束：`uk_projects_tenant_key(tenant_id,key)`；索引 `idx_projects_tenant_status(tenant_id,status)`、`idx_projects_leader(leader_id)`。
说明：项目无物理删除；归档只冻结业务，成员授权/交接例外见 B-09。

### 5.2 project_members

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL，FK projects |
| user_id | CHAR(36) | NOT NULL，FK users |
| role | VARCHAR(20) | NOT NULL；leader/member |
| status | VARCHAR(20) | NOT NULL DEFAULT 'active'；active/removed |
| joined_at | DATETIME(3) | NOT NULL |
| removed_at | DATETIME(3) | NULL |
| updated_at | DATETIME(3) | NOT NULL |

约束：`uk_project_members(project_id,user_id)`；索引 `idx_pm_user(user_id)`、`idx_pm_tenant(tenant_id,user_id)`。
说明：`projects.leader_id` 必须对应一条 active leader 行；交接在同一事务完成。

### 5.3 requirements

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL，FK projects |
| title | VARCHAR(200) | NOT NULL |
| description_md | MEDIUMTEXT | NULL；Markdown + 稳定附件引用 |
| priority | VARCHAR(8) | NOT NULL；P0/P1/P2/P3 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'draft'；draft/confirmed/in_progress/done/cancelled |
| assignee_id | CHAR(36) | NULL；须为项目成员 |
| created_by | CHAR(36) | NOT NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`idx_req_project_status(tenant_id,project_id,status)`、`idx_req_project_assignee(tenant_id,project_id,assignee_id)`、`idx_req_project_updated(tenant_id,project_id,updated_at)`。
FULLTEXT：`ft_req_text(title,description_md)` with ngram；查询必须带 tenant/project 条件。

### 5.4 requirement_status_history

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| requirement_id | CHAR(36) | NOT NULL，FK requirements ON DELETE CASCADE |
| from_status | VARCHAR(20) | NULL；创建时为空 |
| to_status | VARCHAR(20) | NOT NULL |
| actor_id | CHAR(36) | NOT NULL |
| note | VARCHAR(255) | NULL |
| created_at | DATETIME(3) | NOT NULL |

索引：`idx_rsh_req_time(tenant_id,requirement_id,created_at)`。
说明：只记录真实状态变化；同状态保存不写伪历史。

### 5.5 tasks

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL，FK projects |
| requirement_id | CHAR(36) | NULL，FK requirements ON DELETE SET NULL |
| iteration_id | CHAR(36) | NULL，FK iterations ON DELETE SET NULL |
| title | VARCHAR(200) | NOT NULL |
| description_md | MEDIUMTEXT | NULL |
| priority | VARCHAR(8) | NOT NULL；P0–P3 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'todo'；todo/in_progress/blocked/done/cancelled |
| assignee_id | CHAR(36) | NULL；须为项目成员 |
| estimate_hours | DECIMAL(6,2) | NULL；> 0 |
| due_date | DATE | NULL；租户日历 |
| blocked_reason | TEXT | NULL；status=blocked 时必填 |
| created_by | CHAR(36) | NOT NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：
`idx_tasks_project_status(tenant_id,project_id,status)`、
`idx_tasks_project_iteration(tenant_id,project_id,iteration_id)`、
`idx_tasks_assignee_status(tenant_id,assignee_id,status)`、
`idx_tasks_project_due(tenant_id,project_id,due_date)`、
`idx_tasks_project_updated(tenant_id,project_id,updated_at)`、
`idx_tasks_requirement(tenant_id,requirement_id)`。
FULLTEXT：`ft_task_text(title,description_md)` with ngram。
说明：已有工时或进入关闭快照的任务禁止物理删除，改用取消；应用层事务校验。

### 5.6 task_status_history

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| task_id | CHAR(36) | NOT NULL，FK tasks ON DELETE CASCADE |
| from_status | VARCHAR(20) | NULL；创建时为空 |
| to_status | VARCHAR(20) | NOT NULL |
| actor_id | CHAR(36) | NOT NULL |
| metadata | JSON | 阻塞原因、原迭代、重开/移出标识等 |
| created_at | DATETIME(3) | NOT NULL |

索引：`idx_tsh_task_time(tenant_id,task_id,created_at)`、`idx_tsh_tenant_time(tenant_id,created_at)`。
说明：燃尽按实际执行区段和该历史计算；任务删除仅发生在无工时/无快照时，历史可随任务清理。

## 6. 迭代、评论与工时表

### 6.1 iterations

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL，FK projects |
| name | VARCHAR(120) | NOT NULL |
| goal_md | MEDIUMTEXT | NULL；Markdown + 稳定图片引用 |
| status | VARCHAR(20) | NOT NULL DEFAULT 'planned'；planned/active/completed |
| planned_start_date / planned_end_date | DATE | NOT NULL；结束不得早于开始 |
| actual_started_at / actual_ended_at | DATETIME(3) | NULL；实际时刻 |
| created_by | CHAR(36) | NOT NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`idx_iter_project_status(tenant_id,project_id,status)`、`idx_iter_project_dates(tenant_id,project_id,planned_start_date,planned_end_date)`。
说明：同一项目最多一个 active，由 `SELECT ... FOR UPDATE` 锁项目行 + 检查保证；MySQL 无部分唯一索引。

### 6.2 iteration_close_snapshots

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| iteration_id | CHAR(36) | NOT NULL，FK iterations |
| close_seq | INT UNSIGNED | NOT NULL；第几次关闭，从 1 开始 |
| execution_started_at | DATETIME(3) | 本次执行区段开始（首次开始或最近重开） |
| execution_ended_at | DATETIME(3) | 本次关闭实际时刻 |
| completed_count | INT UNSIGNED | 快照时 completed 数 |
| cancelled_count | INT UNSIGNED | 快照时 cancelled 数 |
| remaining_count | INT UNSIGNED | 关闭时被移出的执行态任务数 |
| estimate_hours | DECIMAL(8,2) | 快照内有效任务估算合计 |
| actual_hours | DECIMAL(8,2) | 快照内实际工时合计 |
| snapshot_json | JSON | 任务清单/状态/估算/实际/范围事件摘要；不可变 |
| closed_by | CHAR(36) | NOT NULL |
| closed_at | DATETIME(3) | NOT NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_iter_close(iteration_id,close_seq)`；索引 `idx_close_tenant(tenant_id,closed_at)`。
说明：快照写入后不随补记工时、成员离开、任务重开变化；重开迭代后再关闭生成新 `close_seq`。

### 6.3 iteration_scope_events

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| iteration_id | CHAR(36) | NOT NULL，FK iterations |
| task_id | CHAR(36) | NULL；任务被物理删除后可为空 |
| event_type | VARCHAR(24) | added/removed/carried_over/reopened |
| effective_date | DATE | 租户日历；范围变化当日生效 |
| actor_id | CHAR(36) | NOT NULL |
| metadata | JSON | 原状态、目标迭代、原因等 |
| created_at | DATETIME(3) | NOT NULL |

索引：`idx_scope_iter_date(tenant_id,iteration_id,effective_date)`、`idx_scope_task(task_id)`。
说明：燃尽按范围事件解释当天剩余任务数；关闭结转写 carried_over。

### 6.4 comments

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL |
| document_type | VARCHAR(20) | NOT NULL；requirement/task/iteration |
| document_id | CHAR(36) | NOT NULL |
| author_id | CHAR(36) | NOT NULL |
| body_md | MEDIUMTEXT | NOT NULL；Markdown + 稳定图片引用 |
| version | INT UNSIGNED | NOT NULL DEFAULT 0；编辑冲突检测 |
| created_at / updated_at | DATETIME(3) | NOT NULL |
| deleted_at / deleted_by | DATETIME(3) / CHAR(36) | NULL；软删除后不返回正文 |

索引：`idx_comments_doc(tenant_id,project_id,document_type,document_id,created_at)`、`idx_comments_author(tenant_id,author_id)`。
FULLTEXT：`ft_comment_text(body_md)` with ngram；查询必须带 tenant/project 条件。
说明：评论附件通过 `attachment_references(document_type='comment', document_id=comment.id)` 关联。

### 6.5 mentions

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| comment_id | CHAR(36) | NOT NULL，FK comments ON DELETE CASCADE |
| mentioned_user_id | CHAR(36) | NOT NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_mentions(comment_id,mentioned_user_id)`；索引 `idx_mentions_user(tenant_id,mentioned_user_id,created_at)`。
说明：@ 候选必须是当前项目成员；通知按 B-11 合并。

### 6.6 time_entries

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL，FK projects |
| task_id | CHAR(36) | NULL，FK tasks ON DELETE SET NULL；空表示非任务工时 |
| user_id | CHAR(36) | NOT NULL；工时归属成员 |
| work_date | DATE | NOT NULL；租户日历 |
| hours | DECIMAL(4,2) | NOT NULL；> 0，按租户步长 |
| note | VARCHAR(500) | NULL |
| created_by | CHAR(36) | NOT NULL；实际录入人 |
| updated_by | CHAR(36) | NOT NULL |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：
`idx_te_project_date(tenant_id,project_id,work_date)`、
`idx_te_user_date(tenant_id,user_id,work_date)`、
`idx_te_task(tenant_id,task_id)`、
`idx_te_project_user_date(tenant_id,project_id,user_id,work_date)`。
说明：未来日期拒绝；跨项目日上限由 `time_entry_daily_totals` 事务锁保证；归档项目拒绝补记。

### 6.7 time_entry_daily_totals

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| tenant_id | CHAR(36) | 复合 PK 之一 |
| user_id | CHAR(36) | 复合 PK 之一 |
| work_date | DATE | 复合 PK 之一 |
| total_hours | DECIMAL(5,2) | NOT NULL DEFAULT 0；跨项目合计 |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| updated_at | DATETIME(3) | NOT NULL |

约束：`PRIMARY KEY(tenant_id,user_id,work_date)`；索引 `idx_tedt_tenant_date(tenant_id,work_date)`。
说明：新增/修改/删除工时时锁定该行并重算或增减；并发提交不得突破当前日上限；不跨租户汇总。

## 7. 文件、通知与周报表

### 7.1 attachments

| 字段 | 类型 | 约束/说明 |
| --- | --- | --- |
| id | CHAR(36) | PK；也是 Markdown 稳定引用中的附件 ID |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL；临时图片也归属项目 |
| uploader_id | CHAR(36) | NOT NULL |
| storage_key | VARCHAR(500) | NOT NULL，唯一；七牛对象 Key，不可猜测 |
| original_name | VARCHAR(255) | NOT NULL；仅展示，不作为授权依据 |
| mime_type | VARCHAR(120) | NOT NULL；服务端按字节校验后的真实类型 |
| size_bytes | BIGINT UNSIGNED | NOT NULL；≤ 20×1024×1024 |
| sha256 | CHAR(64) | NULL；完整性/重复检测 |
| status | VARCHAR(16) | NOT NULL DEFAULT 'temp'；temp/active/deleted |
| expires_at | DATETIME(3) | NULL；临时对象保护期 |
| activated_at | DATETIME(3) | NULL；首次正式引用时间 |
| deleted_at | DATETIME(3) | NULL；逻辑删除，立即拒绝新读取 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`uk_attachments_storage(storage_key)`、`idx_att_project(tenant_id,project_id,status)`、`idx_att_uploader(tenant_id,uploader_id,status)`、`idx_att_expires(status,expires_at)`。
说明：内容只在七牛；MySQL 不存文件字节；删除先逻辑删除，再由 DB 任务幂等清理对象。

### 7.2 attachment_references

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL |
| attachment_id | CHAR(36) | NOT NULL，FK attachments |
| document_type | VARCHAR(20) | requirement/task/iteration/comment |
| document_id | CHAR(36) | NOT NULL |
| created_by | CHAR(36) | NOT NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_att_ref(attachment_id,document_type,document_id)`；索引 `idx_att_ref_doc(tenant_id,project_id,document_type,document_id)`、`idx_att_ref_attachment(attachment_id)`。
说明：一个附件可被同项目多文档引用；跨项目引用拒绝；删除文档只删自身引用；无引用且有权才逻辑删除附件。

### 7.3 notifications

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| user_id | CHAR(36) | NOT NULL；接收人 |
| type | VARCHAR(24) | task_assigned/status_changed/comment/mention/due_reminder/weekly_report |
| actor_id | CHAR(36) | NULL；操作者，系统提醒为空 |
| project_id | CHAR(36) | NOT NULL |
| document_type | VARCHAR(20) | requirement/task/comment/weekly_report |
| document_id | CHAR(36) | NOT NULL |
| title_snapshot | VARCHAR(200) | NULL；源不可用时置空/不返回 |
| body_snapshot | VARCHAR(500) | NULL |
| dedupe_key | VARCHAR(160) | NOT NULL；同事件同接收人去重 |
| source_deleted_at | DATETIME(3) | NULL；源删除标记 |
| read_at | DATETIME(3) | NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_notifications_dedupe(tenant_id,user_id,dedupe_key)`；索引 `idx_notif_user_time(tenant_id,user_id,created_at)`、`idx_notif_user_unread(tenant_id,user_id,read_at)`、`idx_notif_type(tenant_id,user_id,type)`。
说明：读取时重验当前项目访问权；失权/源删除返回“对象不可用”，不展标题摘要；全部已读只改当前租户。

### 7.4 notification_preferences

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| user_id | CHAR(36) | NOT NULL |
| type | VARCHAR(24) | 同 notifications.type |
| enabled | TINYINT(1) | NOT NULL DEFAULT 1 |
| updated_at | DATETIME(3) | NOT NULL |

约束：`uk_notif_pref(tenant_id,user_id,type)`。
说明：组织默认值只在用户未保存该类型偏好时初始化；个人已保存优先；关闭只影响新事件。

### 7.5 weekly_reports

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| project_id | CHAR(36) | NOT NULL |
| period_start / period_end | DATE | NOT NULL；租户日历闭区间 |
| content_md | MEDIUMTEXT | NOT NULL；AI 生成的 Markdown 报告 |
| stats_json | JSON | NOT NULL；系统统计快照与口径 |
| request_id | CHAR(36) | NOT NULL；幂等/回查 |
| ai_request_id | CHAR(36) | NULL |
| provider_name | VARCHAR(120) | NULL；生成时绑定快照 |
| model | VARCHAR(120) | NULL |
| generated_by | CHAR(36) | NOT NULL |
| generated_at | DATETIME(3) | NOT NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_reports_request(tenant_id,request_id)`；索引 `idx_reports_project_time(tenant_id,project_id,generated_at)`。
说明：报告保存生成时统计口径，不随后续任务/工时变化自动重写；删除由创建者/负责人执行并审计。

## 8. AI 与基础设施表

### 8.1 ai_providers

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| name | VARCHAR(120) | NOT NULL |
| base_url | VARCHAR(500) | NOT NULL；HTTPS，内网 HTTP 需提示 |
| api_key_ciphertext | TEXT | NOT NULL；AES-256-GCM 密文 |
| api_key_iv | VARCHAR(64) | NOT NULL |
| api_key_tag | VARCHAR(64) | NOT NULL |
| key_version | INT UNSIGNED | NOT NULL DEFAULT 1；主密钥版本 |
| enabled | TINYINT(1) | NOT NULL DEFAULT 1 |
| timeout_ms | INT UNSIGNED | NOT NULL DEFAULT 60000；最大 60000 |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`uk_ai_provider_name(tenant_id,name)`、`idx_ai_provider_enabled(tenant_id,enabled)`。
说明：Key 留空保存表示保留旧值；接口只返回“已配置”标志；绑定中的提供商不能删除。

### 8.2 ai_feature_configs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| feature | VARCHAR(32) | breakdown/weekly_report/risk_advice |
| enabled | TINYINT(1) | NOT NULL DEFAULT 0 |
| provider_id | CHAR(36) | NULL，FK ai_providers |
| model | VARCHAR(120) | NULL；启用时必填 |
| temperature | DECIMAL(3,2) | NULL；空表示模型默认 |
| max_output_tokens | INT UNSIGNED | NOT NULL DEFAULT 4096 |
| prompt_template | MEDIUMTEXT | NULL；空表示使用内置默认 |
| custom_prompt | TINYINT(1) | NOT NULL DEFAULT 0；是否有组织自定义 |
| version | INT UNSIGNED | NOT NULL DEFAULT 0 |
| updated_by | CHAR(36) | NULL |
| created_at / updated_at | DATETIME(3) | NOT NULL |

约束：`uk_ai_feature(tenant_id,feature)`；索引 `idx_ai_feature_provider(provider_id)`。
说明：内置默认正文在代码中，不存表；恢复默认 = 清空 `prompt_template` 且 `custom_prompt=0`；未知变量保存拒绝。

### 8.3 ai_requests

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| user_id | CHAR(36) | NOT NULL；发起人 |
| feature | VARCHAR(32) | breakdown/weekly_report/risk_advice |
| request_key | VARCHAR(64) | 客户端幂等键/回查键 |
| status | VARCHAR(16) | processing/success/failed/invalid |
| input_hash | CHAR(64) | 输入摘要；用于源变更/重试判断 |
| provider_id | CHAR(36) | NULL |
| feature_config_id | CHAR(36) | NULL |
| model | VARCHAR(120) | NULL |
| report_id | CHAR(36) | NULL；仅周报成功 |
| error_code | VARCHAR(64) | NULL |
| started_at / finished_at | DATETIME(3) | NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_ai_request(tenant_id,user_id,feature,request_key)`；索引 `idx_ai_req_status(tenant_id,status,created_at)`、`idx_ai_req_report(report_id)`。
说明：拆解/风险建议只保留请求与用量，不持久化临时草稿；周报成功关联 `weekly_reports`；关闭能力/失权/归档将在途结果标 invalid。

### 8.4 ai_attempts

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| ai_request_id | CHAR(36) | NOT NULL，FK ai_requests |
| feature | VARCHAR(32) | 冗余，便于用量查询 |
| provider_id | CHAR(36) | NOT NULL |
| attempt_no | INT UNSIGNED | NOT NULL；从 1 开始 |
| status | VARCHAR(16) | success/failed |
| http_status | INT | NULL |
| latency_ms | INT UNSIGNED | NULL |
| prompt_tokens | INT UNSIGNED | NULL |
| completion_tokens | INT UNSIGNED | NULL |
| total_tokens | INT UNSIGNED | NULL |
| estimated_usage | TINYINT(1) | NOT NULL DEFAULT 0；供应商缺 usage 时为 1 |
| error_code | VARCHAR(64) | NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_ai_attempt(ai_request_id,attempt_no)`；索引 `idx_ai_attempt_tenant_time(tenant_id,created_at)`、`idx_ai_attempt_feature(tenant_id,feature,created_at)`。
说明：每次供应商尝试都记录；失败/重试消耗计入用量；缺失 usage 不按 0 计。

### 8.5 ai_usage_monthly

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| tenant_id | CHAR(36) | 复合 PK |
| month | CHAR(7) | 复合 PK；租户时区 YYYY-MM |
| feature | VARCHAR(32) | 复合 PK |
| call_count | INT UNSIGNED | 用户生成次数 |
| attempt_count | INT UNSIGNED | 供应商尝试次数 |
| success_count | INT UNSIGNED | 成功尝试次数 |
| prompt_tokens | BIGINT UNSIGNED | 实际/估算合计 |
| completion_tokens | BIGINT UNSIGNED | 实际/估算合计 |
| total_tokens | BIGINT UNSIGNED | 实际/估算合计 |
| estimated_tokens | BIGINT UNSIGNED | 其中估算部分 |
| updated_at | DATETIME(3) | NOT NULL |

约束：`PRIMARY KEY(tenant_id,month,feature)`。
说明：每次 attempt 事务内更新；配额检查读 `total_tokens`；在途并发可超出，界面明确为调用控制而非硬计费封顶。

### 8.6 jobs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| type | VARCHAR(40) | due_reminder/attachment_temp_cleanup/attachment_delete_retry/audit_retention_cleanup |
| payload_json | JSON | 任务参数 |
| status | VARCHAR(16) | pending/running/succeeded/failed |
| run_at | DATETIME(3) | NOT NULL |
| locked_by | VARCHAR(64) | NULL；副本/进程标识 |
| locked_at | DATETIME(3) | NULL |
| attempts | INT UNSIGNED | NOT NULL DEFAULT 0 |
| max_attempts | INT UNSIGNED | NOT NULL DEFAULT 5 |
| last_error | TEXT | NULL |
| dedupe_key | VARCHAR(160) | NULL，唯一；幂等任务键 |
| created_at / updated_at | DATETIME(3) | NOT NULL |

索引：`idx_jobs_claim(status,run_at)`、`idx_jobs_type(status,run_at)`、`uk_jobs_dedupe(dedupe_key)`。
说明：多副本用 `SELECT ... FOR UPDATE SKIP LOCKED` 领取；`@nestjs/schedule` 只负责触发，不承载唯一状态。

### 8.7 job_runs

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| job_id | CHAR(36) | NOT NULL，FK jobs |
| status | VARCHAR(16) | succeeded/failed |
| started_at / finished_at | DATETIME(3) | NOT NULL |
| error | TEXT | NULL |
| created_at | DATETIME(3) | NOT NULL |

索引：`idx_job_runs_job(job_id,started_at)`。

### 8.8 idempotency_keys

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | CHAR(36) | PK |
| tenant_id | CHAR(36) | NOT NULL |
| user_id | CHAR(36) | NOT NULL |
| scope | VARCHAR(40) | 如 task.create、comment.create |
| key | VARCHAR(64) | 客户端幂等键 |
| request_hash | CHAR(64) | 请求体摘要；同键不同体拒绝 |
| status | VARCHAR(16) | processing/success/failed |
| response_json | JSON | NULL；成功响应快照 |
| expires_at | DATETIME(3) | NOT NULL |
| created_at | DATETIME(3) | NOT NULL |

约束：`uk_idem(tenant_id,user_id,scope,key)`；索引 `idx_idem_expires(expires_at)`。
说明：AI 周报用 `ai_requests`；任务确认/评论等关键写操作可用此表；过期由 DB 任务清理。

## 9. 索引、搜索与保留

- 所有租户业务表组合索引以 `tenant_id` 开头；跨租户查询仅平台生命周期表。
- FULLTEXT：`requirements(title,description_md)`、`tasks(title,description_md)`、`comments(body_md)`；MySQL 8.4 `ngram_token_size=2`；Prisma `@@fulltext` 不支持时用原生迁移。
- 审计保留 180 天；临时附件保护期默认 24 小时；`ai_attempts` 可按 180 天归档；`time_entries` 不自动删除。
- `iteration_close_snapshots.snapshot_json`、`weekly_reports.stats_json` 只读展示，不做跨 JSON 查询。
- 大表分页：任务/搜索/通知用游标；配置类用 offset；避免深分页。

## 10. 待确认/实现注意

1. **Owner/Leader/进行中迭代的唯一性**：MySQL 无部分唯一索引。v1 用事务 + 行锁 + 集成测试；若需要数据库兜底，可加生成列唯一索引（需原生迁移）。
2. **Prisma 与 FULLTEXT/SKIP LOCKED**：`SKIP LOCKED`、FULLTEXT、生成列可能需要 `$queryRaw`/原生迁移；不影响选型，但 Plan 要列出迁移任务。
3. **七牛对象 Key**：建议 `tenant/<tenantId>/project/<projectId>/<uuidv7>`；不包含原文件名；Bucket 私有。
4. **附件引用格式**：Markdown 保存稳定引用（如 `aiflow-attachment:<attachmentId>`），前端渲染时解析；不要把七牛签名地址写入正文。
5. **工时日合计**：新增/修改/删除必须在同一事务锁定 `time_entry_daily_totals`；跨租户不汇总。
6. **通知快照**：源删除/失权时不返回 `title_snapshot/body_snapshot`；读取时重验权限。
7. **AI 用量月份**：按租户时区自然月；跨月请求以调用开始时间归属。
8. **审计与状态历史**：审计不替代 `task_status_history`/`requirement_status_history`；两者都保留。
9. **数据量**：20 万任务/100 万工时的压测需覆盖仪表盘、工时报表、搜索、通知；必要时加项目/成员日汇总表，但不先引入 Redis。





