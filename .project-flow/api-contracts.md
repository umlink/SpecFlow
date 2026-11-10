# AIFlow API 实现契约

2026-11-10 当前接入调整：/api/mcp 固定返回 HTTP 410 / MCP_DISABLED，仅 SpecFlow 的 /api/developer/* 继续可用。下方历史 MCP 合约不表示已启用，见[本轮说明](changes/specflow-only-access.md)。

- 修订：api-contracts r7；基线 spec r15 / design r7 / [architecture r6](architecture.md) / data-model r6；上一版见 [r6](history/api-contracts-r6.md)。本文件说明v1行为与已落实的具体传输约定；实际接口以Controller/Zod生成的OpenAPI为准，全集静态核对见[接口清单](evidence/api-inventory.json)。接口存在不代表所有验收、浏览器或部署/真实云联调已通过。
- 前缀 `/api`；生产同源 HTTPS。表中 `T=/tenants/{tenantId}`，`P=T/projects/{projectId}`，`id` 均在所属资源路径下。T 必须与 access 当前作用域一致；不能凭路径切组织。
- 业务状态与权限采用 B-01/B-05/B-09/B-10/B-11；下表缩写 PM=项目负责人或已加入项目的组织 Owner/Admin，OA=组织 Owner/Admin。组织管理权不自动给项目内容权。

## 1. 通用数据与失败语义

之前的153个REST接口已沿任务试点统一响应声明（本轮推广144个）；operationId、路径、成功状态/对象、额外202、Cookie/CSRF与业务规则不变。普通JSON/204采用ApiEndpoint；SSE、Excel、附件、HTML用不启用JSON序列化的ApiRawEndpoint；MCP保留原生入口。路径使用原生Param schema，保留各入口原UUID版本及大小写/Nil/Max范围、已有feature/key约束和ParseIntPipe序号语义，不一律收紧为v7。由ParseUUIDPipe迁移的非法UUID仍HTTP400、业务码统一FIELD_VALIDATION(1005)，替代HTTP_ERROR(1018)并提供字段错误；原schema入口错误码不变。41个幂等操作只保留一个小写idempotency-key文档参数（HTTP头仍大小写不敏感），范围与现有1～64位可见非空白ASCII一致。公共错误仍通过同一problemSchema导出Problem组件，实际错误外壳/状态/Retry-After不变。当时为122 paths/153 operations，特殊协议、兼容边界及逐操作比较见[全量改造](changes/controller-declarations-rollout.md)，原[试点记录](changes/task-controller-simplification.md)保留。

同轮按用户要求增加 `POST P/requirements/{requirementId}/breakdown-requests/stream`、`GET .../breakdown-requests/by-key/{key}` 和 `POST .../breakdown-requests/{requestId}/cancel`。流式事件与分析相同，preview载荷为只读的 `answerMd` 增量文本；最终completed复用Breakdown响应。生成请求体现为对话消息数组 `messages[{role,contentMd}]`，最后一条必须来自用户；按键读取与取消绑定本人、组织、项目及源需求；成功临时结果只回查状态，不持久化或重建草稿。未完成/失效/取消的预览不能提交创建任务。

V11-15 增加 `POST P/requirements/{requirementId}/analysis-conversations/{cid}/messages/stream`，复用分析请求体、JWT 和 Idempotency-Key。成功为 SSE，不套 JSON 外壳；每帧 data 的 Zod schema 直接导出到 `text/event-stream`，该 schema 描述单帧内容。开启流前的错误仍为原 JSON 外壳及真实 HTTP 状态，流内错误用 error 事件（数字业务码、status、可空 AI requestId）表示。started/preview/reset/completed/error 及断流回查规则见[变更](changes/ai-streaming.md)。该阶段静态 REST 为122 paths/153 operations；MCP仍独立计数。

需求、任务、迭代的响应增加只读 `code`（最长32字符，`<项目key>-<R/T/I>-<流水号>`）；对应项目列表 GET 支持可选 `code` 精确筛选。工作台各事项及组织搜索结果返回 code；评论搜索结果的 code 表示所属需求/任务编码。组织搜索 `q` 为完整需求/任务编码时使用唯一索引精确匹配，`mode=code`；全文与字面搜索仍返回 `fulltext/like`，迭代不加入组织搜索。创建/编辑 Body 不接受 code，仍以原 UUID 路径定位并重验访问权限。详见 [业务编码变更](changes/business-codes.md)。

| 契约     | 字段/规则                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ID、时间 | UUIDv7 字符串；事件 ISO 8601 UTC，日期 YYYY-MM-DD。tenant/project/user 只取验证上下文/白名单路径参数，不允许 Body 越权赋值                                                                                                                                                                                                                                                                 |
| 工时     | estimateHours/hours/aggregateHours 均十进制字符串，空估算为 null；最多两位小数。单条工时/任务估算沿用各字段范围及组织设置；迭代关闭预览/快照的估算合计与实际工时合计按 DECIMAL(12,2)，范围0～9999999999.99h，不能套用单条上限、截断或钳制；精确十进制求和/序列化，不用 JS 浮点判上限                                                                                                       |
| 文本     | title≤200、项目/迭代名≤120、备注≤500，沿模型长度；Markdown utf8 预算由 DTO/请求限制明确，返回 FIELD_VALIDATION，不能静默截断；禁止原始 HTML/JSX 执行，图片仅稳定附件引用                                                                                                                                                                                                                   |
| 写入版本 | 有独立version的可编辑对象，其Patch/状态/删除携带version整数≥0；DELETE使用查询参数`?version=n`。状态单独action，不接受普通Patch.status；受保护字段严格拒绝。无独立version的资格/一次令牌/附件状态动作按下方例外保护，不补造版本字段                                                                                                                                                         |
| 幂等     | 明确使用短写/AI请求幂等的创建、状态、删除关键写带Idempotency-Key；工时Patch也带该键。具体必填header由各操作OpenAPI声明，下方例外不存秘密响应缓存。键为1～64位可见非空白ASCII且大小写敏感；scope 是≤40位固定操作码，如 task.reopen；摘要覆盖方法、含真实资源ID的规范路径、规范化Body与版本（含DELETE查询version）。纯读取不带幂等键；同键不同对象/参数409；同次操作保留键，明确新操作用新键 |
| 成功     | 读取/命令 200；新建资源 201；删除无响应正文 204；AI 已有请求仍处理中 202。成功统一返回 `{code:0,data,message:"OK",success:true,requestId}`，业务对象放在 `data`；204、Excel/附件流和健康检查不套壳                                                                                                                                                                                              |
| List     | 外壳 `data` 内为 `{items,pageInfo:{nextCursor,hasMore},total}`；游标列表默认20/最大100、显式稳定排序含唯一 id，total 为本次同过滤/同作用域的精确数量；配置/管理列表`{items,total,offset,limit}`；`/me/tenants`为本人组织选择摘要数组，附件列表为单文档引用集合`{items}`，二者不是全租户业务分页接口                                                                                            |
| 游标     | 服务端不透明 cursor 绑定 tenant/project/过滤/排序，越界或换筛选返回400；同一数据集不重复不丢失。列表变化时重新刷新，不提供跨多个 HTTP 页的长期数据库事务快照                                                                                                                                                                                                                               |
| 错误     | `application/json`：`{code,data:null,message,success:false,requestId,errors?,aiRequestId?}`；HTTP 状态仍为真实 4xx/5xx，不把失败包装成 200；errors 项 `{path,code,message}`。`code` 为数字业务码，不把 SQL/堆栈/原始上游错误给用户                                                                                                                                                         |

下文英文名为内部稳定码，对外由 [error-code-numbers.ts](../server/src/common/errors/error-code-numbers.ts) 映射为数字码：1xxx 通用/HTTP、11xx 身份/组织、12xx 项目/迭代、13xx 需求/任务/评论、14xx 工时、15xx 附件/存储、16xx AI；成功为 0。

400 FIELD_VALIDATION/TASK_ITERATION_MISMATCH/REQUIREMENT_NOT_PLANNED；401 AUTH_REQUIRED/AUTH_EXPIRED 仅全局账号/会话认证；403 TENANT_DISABLED/MEMBERSHIP_INACTIVE/FORBIDDEN；读不存在或越权对象统一 404 NOT_FOUND，不泄露存在性；409 VERSION_CONFLICT/STATE_CONFLICT/SOURCE_CHANGED/IDEMPOTENCY_CONFLICT/ITERATION_ALREADY_ACTIVE；413 FILE_TOO_LARGE；415 FILE_TYPE_NOT_ALLOWED；429 RATE_LIMITED/AI_QUOTA_EXCEEDED；502 UPSTREAM_ERROR；503 STORAGE_UNAVAILABLE/DEPENDENCY_UNAVAILABLE；504 AI_TIMEOUT/QUERY_TIMEOUT。项目归档写返回 409 PROJECT_ARCHIVED。错误仅在当前用户有权看到的范围给原因，不把供应商401变为 AUTH_REQUIRED。

GET 可在临时网络/5xx 自动重试最多一次；写操作不盲目自动重放。用户主动重试先判断是否结果未知、是否可查原请求，再复用原键；409 保留本人输入。所有重放先验当前权限再读旧响应，已删资源不可回放旧敏感内容。

### 明确的版本与幂等例外

- 认证注册依赖账号唯一约束；Cookie轮换/改密依赖family、tokenVersion、当前密码和事务；邀请接受/恢复完成依赖一次token消费。它们不使用通用Idempotency-Key，也不缓存密码或新令牌响应。Cookie写入的login/register/refresh/logout/change-password/password-resets/complete均须先GET `/auth/csrf`，再发送同源Origin与X-CSRF-Token；refresh还依赖HttpOnly refresh Cookie，logout在Cookie缺失时仍可安全清理。JWT-public不等于没有CSRF/Cookie约束。
- 平台创建组织依赖slug唯一约束；平台启停/替换待领取Owner邀请、Owner转让和组织设置使用相应version。组织成员角色/停用/恢复/移除、邀请撤销/重建锁当前组织、资格/邀请并实时重验，表中没有独立version列，不伪造版本条件。
- 组织/Owner邀请签发、重建以及平台密码恢复签发只在本次返回一次性秘密，数据库存哈希，不用通用幂等响应缓存保存明文链接。未知网络结果先读取邀请/组织摘要，再明确执行新签发；不自动无界重发或恢复旧明文链接。
- 通知已读条件更新readAt，个人偏好按本人类型设置；模板虚拟预览及邀请inspect是POST读取/计算，不需要通用幂等键。它们不产生可重复执行的业务创建。
- multipart上传每次建立独立temp意图，通过意图状态/存储Key与提交资格防迟到完成，不使用通用JSON幂等缓存。附件删除在当前资格、引用与状态锁下转deleted；引用解绑校验所属文档version。二者无独立附件version/通用幂等键，不把已删意图复活。

### 基本响应对象

- Project：`id,key,name,description,startDate,endDate,status,leader,version`；无项目内容权的管理元数据响应不含完成率/任务/工时等聚合。
- Requirement：`id,projectId,title,descriptionMd,priority,status,assignee,iterationId,hasCloseSnapshot,version,createdBy,createdAt,updatedAt`；Task 沿用公共字段并加 `requirementId,estimateHours,dueDate,blockedReason`。iterationId 为当前实际归属的字符串 ID 或 null；终态任务返回自身保留的原迭代，不从需求覆盖。hasCloseSnapshot 为只读布尔值，映射各自的 has_close_snapshot；列表/详情及写入响应均返回，客户端创建/修改该标识拒绝。它只表示历史删除保护，不能替代权限及其他删除条件校验。引用字段为授权的简要对象或 null。
- Iteration：`id,name,goalMd,status,plannedStartDate,plannedEndDate,actualStartedAt,actualEndedAt,version,currentExecution`；历史关闭记录独立读取，不用当前值覆盖。
- TimeEntry：`id,projectId,taskId,user,workDate,hours,note,version`；普通成员的非本人条目根本不返回，不能只清空 note 假装已隔离。
- Attachment：`id,originalName,mimeType,sizeBytes,uploaderId,status,expiresAt,createdAt,contentPath,stableReference`；文档附件列表额外含`referenceId,referenceType`；不返回 storageKey、AK/SK 或七牛 URL。contentPath 为相对应用路径，图片组件通过认证 fetch Blob 使用。

### 列表性能补充（SRC-026）

- Requirement/Task 列表返回相应摘要：沿基本响应对象去掉 `descriptionMd`，Task 同时去掉 `blockedReason` 正文；状态、迭代、删除保护、版本、负责人等展示字段保留。详情/写响应仍按原完整对象定义。不得通过列表预取评论、附件内容和完整历史。专门按文档分页的评论读取返回所选评论正文，不在需求/任务摘要中嵌入评论。
- 任务默认排序 `updatedAt DESC,id DESC`；游标绑定排序与筛选。看板每列按单一status分别请求当前任务列表，独立nextCursor/hasMore/精确total；不新增看板聚合API。列表和精确total的过滤/授权及一致性读要求见 [架构 §4.4](architecture.md#44-必须落实的性能边界src-026)，total始终为全部匹配数，不是当前页或剩余页数。
- 资源满额429沿 RATE_LIMITED并带Retry-After；DB不可用/池耗尽503沿 DEPENDENCY_UNAVAILABLE。查询预算耗尽504 QUERY_TIMEOUT，不返回部分列表/假总数；前端保留筛选，显式重试，不无界自动重发。文件/导出已输出字节后的错误仍中断传输，不拼接新错误外壳。
- 正式虚拟列表配合服务端每页默认20/最多100；不改变精确total、权限、幂等或批量原子命令。业务DTO与Controller已生成OpenAPI；变更时同批导出摘要、错误和Retry-After契约并生成前端类型。

## 2. 全局认证与恢复（REQ-001）

| 方法 / 路径                           | 输入 → 输出                                                                             | 权限与约束                                                                                                                                                          |
| ------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/auth/register`                 | email,username,password,displayName → UserSummary                                       | Public + 限流；注册不创建组织/Owner，不自动授项目权限                                                                                                               |
| POST `/auth/login`                    | identifier,password → accessToken,expiresIn,user,tenants；Set-Cookie refresh            | Public + 共享失败窗口；错误统一凭据无效；无/停用组织也可全局登录                                                                                                    |
| GET `/auth/csrf`                      | → csrfToken                                                                             | 同源 CSRF 引导，不含 refresh/密码；Cookie 认证写操作发 X-CSRF-Token 并验 Origin                                                                                     |
| POST `/auth/refresh`                  | HttpOnly refresh cookie + tenantId?（本标签目标，无则全局）→新 accessToken；轮换 cookie | 客户端同源跨标签锁内串行；校验 family/账号版本/期限和目标成员资格；目标组织不可用仅返回全局身份及 tenantUnavailable 提示，不扩大权限、不切到其他标签组织            |
| POST `/auth/logout`                   | cookie →204并清 cookie                                                                  | CSRF；幂等撤销当前 family，不影响其他 family                                                                                                                        |
| POST `/auth/change-password`          | currentPassword,newPassword →新 accessToken/轮换 cookie                                 | 已登录+CSRF；当前请求续新版本，其他会话及此前未使用恢复链接撤销；跨标签通知凭据变化，不传 token；成功/失败脱敏审计                                                  |
| GET `/me`、GET `/me/tenants`          | →账号摘要 / 所属组织生命周期与本人角色                                                  | 全局账号；不返回组织业务数据                                                                                                                                        |
| POST `/auth/switch-tenant`            | tenantId →新 accessToken                                                                | 已登录且正常成员/组织；失败不清全局账号/已有草稿；单独权限选择不依赖旧租户可用                                                                                      |
| POST `/auth/password-resets/complete` | token,newPassword →204                                                                  | Public+CSRF/限流；锁用户后重验 token 未用/未撤销/未过期；改密、本链接消费、撤其他恢复链接及全部旧会话同事务；不自动登录                                             |
| POST `/invitations/inspect`           | token →type,tenantName,expiresAt,availability                                           | 最少信息；token 不在请求日志；可提示需登录，不展示成员列表                                                                                                          |
| POST `/invitations/accept`            | token →tenantMembership                                                                 | 已登录且邮箱绑定；锁组织/资格/邀请；Owner 激活 pending；member：active 拒绝且不改角色、disabled 拒绝请显式恢复、removed 仅移除后新邀；撤销/过期/已用/撤权前邀请拒绝 |

邮箱与用户名统一 trim + lowercase 后存储、唯一校验和查询；用户名为 1～64 字符，禁止 @ 和内部空白。identifier 含 @ 仅查 email，否则仅查 username，不做 OR 兜底；邀请邮箱、平台账号初始化和恢复查询共用该规则，不修改密码内容。

跨标签所有会改变认证 Cookie 的请求共用同一认证互斥区，不自动重试结果未知的 refresh；真实重放撤销 family。各标签仅持有自己作用域的 access，不广播密钥/令牌。

邀请与恢复链接前端从 URL fragment 取 token，立刻清地址栏临时参数；请求 Body 及日志脱敏，Referrer-Policy 防泄露。组织邀请7天，恢复链接实现默认30分钟且一次性；恢复有效期是安全实现参数，不开放租户配置。

## 3. 平台与组织（REQ-001/011）

| 方法 / 路径                                                       | 输入 → 输出                                                | 权限与约束                                                                                                                          |
| ----------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| GET/POST `/platform/tenants`                                      | offset列表 / name,slug,ownerEmail → pending组织+一次性链接 | 平台身份；先建无 Owner 的组织及专用邀请，不创建业务项目                                                                             |
| POST `/platform/tenants/{id}/disable`、`/enable`                  | version →新状态                                            | 平台身份；启用恢复停用前阶段，不恢复被撤资格/重跑请求                                                                               |
| POST `/platform/tenants/{id}/owner-invitations`                   | ownerEmail,version →新专用链接                             | 仅未领取阶段，可撤旧/改邮箱；已激活不由平台改 Owner                                                                                 |
| POST `/platform/password-resets`                                  | userIdentifier,verifiedReason →一次性恢复链接              | 平台人工核验；锁账号后撤销此前全部未使用恢复链接再签新链接；租户管理员不可访问，无代登录                                            |
| GET `/platform/audit-logs`                                        | 时间/action筛选 →平台日志列表                              | 仅 tenant_id 为空的生命周期/恢复日志；无业务正文                                                                                    |
| GET/PATCH `T/settings`                                            | →设置 / version+本次白名单字段 →生效设置                   | OA；时区/风险/工时/工作制/通知默认，不追改历史；AI 字段经 §9 明确接口                                                               |
| GET `T/members`                                                   | status/role/offset/limit筛选 →分页成员列表                 | OA 管理资格；业务负责人候选另查项目范围                                                                                             |
| POST `T/members/{userId}/role`、`/disable`、`/restore`、`/remove` | 目标角色或显式清空负责人确认 →成员结果                     | OA；Owner 单独转让；停用/移除同事务撤销该邮箱所有 pending member 邀请，并使相应 temp 上传失效；restore 不恢复项目/旧邀/旧上传       |
| POST `T/owner-transfer`                                           | targetUserId,version →新 Owner 摘要                        | 仅当前 Owner；目标正常成员，原子更新两处角色/Owner并审计                                                                            |
| GET/POST `T/invitations`                                          | offset/limit分页列表 / email →member邀请及一次性链接       | OA；active 409 ALREADY_MEMBER、disabled 403 MEMBERSHIP_INACTIVE；未加入/removed 可新邀，同邮箱旧 pending 全部撤销，不改正常成员角色 |
| POST `T/invitations/{id}/revoke`、`/regenerate`                   | →状态 / 新链接                                             | OA；重建同样检查目标成员状态并撤全部旧 pending；消费/撤销/停用/移除持共同组织锁，旧邀请不可跨撤权恢复                               |

成员/邀请动作即使没有独立 version 列也锁当前资格/邀请及组织行，重验角色与交接条件；不能用客户端角色覆盖数据库角色。Owner 转让的组织 version 防旧管理视图覆盖。

## 4. 项目与访问管理（REQ-002）

| 方法 / 路径                  | 输入 → 输出                                       | 权限与约束                                                                             |
| ---------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| GET/POST `T/projects`        | 有权项目列表 / key,name,description,日期 →Project | 正常成员可创建，自己自动 leader + 开放成员区间；OA 无成员时仅管理元数据视图            |
| GET/PATCH `P`                | →Project / version+名称描述日期 →Project          | 业务读取需成员；基本编辑负责人/OA；归档基本内容只读                                    |
| GET `P/management`           | →项目基本信息/成员管理上下文                      | 负责人/OA 可在未加入时使用；不带业务统计/标题                                          |
| GET/POST `P/members`         | →成员 / userId →新资格                            | 有管理权；目标为正常租户成员，自加也显式操作并审计                                     |
| POST `P/leader-transfer`     | targetUserId,version →Project                     | 管理权，目标已在项目且正常；同事务改 leader 与角色                                     |
| DELETE `P/members/{userId}`  | confirmUnassign（明确确认未完成事项清空）→204     | 管理权；负责人须先交接；任务/需求改派走现有逐条编辑，安全清空按 B-09，不自动变业务状态 |
| POST `P/archive`、`/restore` | version →Project                                  | 管理权；归档不改任务/迭代状态；归档仍可管理资格/交接，不提供 DELETE P                  |
| GET `P/member-candidates`    | q →当前有权成员摘要                               | 项目成员，供负责人/@选择；不返回整个租户候选到普通业务页                               |

归档安全例外的 action 在后端显式列举；通用“管理者可写归档项目”开关禁止存在。

## 5. 需求、任务、评论与引用（REQ-003/004/012/015）

| 方法 / 路径                                  | 输入 → 输出                                                                                                                             | 规则                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET/POST `P/requirements`                    | 状态/优先级/负责人/迭代（含 `unplanned=true`）游标列表 / title,descriptionMd,priority,assigneeId?,iterationId?,attachments →Requirement | 项目成员；创建 draft，负责人与迭代可空；非空迭代须同项目 planned/active；进入 in_progress 前服务端校验迭代非空                                                                                                                                                                                                                                                                                                                            |
| GET/PATCH/DELETE `P/requirements/{id}`       | 详情 / version+可编辑字段 / version →结果                                                                                               | 删除权按 B-01/04；has_close_snapshot=true 时禁止物理删除，返回409 STATE_CONFLICT 并提示取消；任务解绑不删任务，自身评论/引用清理；有当前迭代时写 requirement removed 范围事件；不能 Patch status 或 iterationId，迭代归属用专用动作                                                                                                                                                                                                       |
| POST `P/requirements/{id}/move-iteration`    | version,iterationId(null) + Idempotency-Key →Requirement                                                                                | 项目成员；目标须同项目 planned/active 或 null；需求须为未完成状态，done/cancelled 须先重开；锁项目/需求/涉及任务后事务执行，未完成执行态任务同事务跟随，终态任务保留原迭代；写范围事件和审计；来源为已完成迭代时拒绝，须先重开需求                                                                                                                                                                                                        |
| POST `P/requirements/{id}/transition`        | version,to,confirmCompletion? →Requirement                                                                                              | 草案/确认/实现中可互转或完成；有未完成/无有效任务时须显式确认；进入 in_progress 时需求必须已排期；完成/取消起点须专用动作                                                                                                                                                                                                                                                                                                                 |
| POST `P/requirements/{id}/cancel`、`/reopen` | version,confirm 或 version,target →Requirement                                                                                          | 取消不自动改任务；取消重开只能 draft，完成重开选 draft/confirmed/in_progress；从已完成迭代重开先清空归属且禁止直接到 in_progress；其他情况保留当前归属（可空），进入 in_progress 须已排期；重开时同事务对齐全部未完成任务的迭代，终态任务及所有任务状态不变，变更写范围事件/审计；仅重开迭代不触发对齐                                                                                                                                    |
| GET `P/requirements/{id}/history`            | →状态事件列表                                                                                                                           | 成员；真实变化，无伪状态历史                                                                                                                                                                                                                                                                                                                                                                                                              |
| GET/POST `P/tasks`                           | 状态/优先级/负责人/需求/迭代/日期游标列表 / TaskCreate →Task                                                                            | TaskCreate=title,descriptionMd,priority,assigneeId?,estimateHours?,dueDate?,requirementId?,iterationId?,attachments,confirmCompletedRequirement?；无需求时 iterationId 可空或 planned/active；有需求时服务端取 requirement.iterationId，传入不一致返回400 TASK_ITERATION_MISMATCH；需求未排期却带 iterationId 返回400 REQUIREMENT_NOT_PLANNED；需求当前迭代为 completed 时拒绝新建任务，须先重开需求，再按排期规则移入开放迭代；创建 todo |
| GET/PATCH/DELETE `P/tasks/{id}`              | 详情 / version+非状态字段 / version                                                                                                     | 同项目关系；取消需求不能新关联；完成需求须明确确认保留完成或先重开；有需求任务不能直接改 iterationId；改 requirementId 仅限目标需求与任务当前迭代一致或同为未排期，否则先移动需求；终态任务不得改 requirementId/iterationId；无需求任务可改 iterationId；有工时或has_close_snapshot=true不能物理删；曾入快照后重开/移出仍禁删                                                                                                             |
| POST `P/tasks/{id}/transition`               | version,to,blockedReason? →Task                                                                                                         | 执行态互转/完成；进入 blocked 必填原因，终态不能直接切换；关联需求 done/cancelled 且 requirement.iterationId 非空、task.iterationId 为空时，互转/完成返回409 STATE_CONFLICT且不改任务，提示先重开需求对齐归属；事务内锁定重验需求/任务，取消及普通内容/评论/附件/工时维护仍按各自规则                                                                                                                                                     |
| POST `P/tasks/{id}/cancel`、`/reopen`        | version,confirm →Task                                                                                                                   | 重开固定 todo；有需求时取需求当前迭代（可空），若需求仍属 completed 迭代则409 STATE_CONFLICT，提示先重开需求，任务状态/归属均不变；无需求时原迭代关闭则清空、开放或空则保留；事务内重验需求及迭代，归属变化记范围事件/审计；不自动改需求或旧快照                                                                                                                                                                                          |
| GET `P/tasks/{id}/history`                   | →状态事件列表                                                                                                                           | 留原任务版本/时刻；用户不可篡改历史                                                                                                                                                                                                                                                                                                                                                                                                       |
| GET/POST `P/comments`                        | documentType,documentId / 同前+bodyMd,mentions,attachments →Comment                                                                     | 评论业务入口仅 requirement/task；解析 @ 必须与当前项目成员一致，不允许任意 userId 通知                                                                                                                                                                                                                                                                                                                                                    |
| PATCH/DELETE `P/comments/{id}`               | version,bodyMd,mentions,attachments / version                                                                                           | 本人编辑/删；PM 可删他人但不可冒充编辑；编辑只给新增 @ 发提及                                                                                                                                                                                                                                                                                                                                                                             |
| DELETE `P/attachment-references/{id}`        | version（所属文档）→204                                                                                                                 | 普通 mount 解绑，授权按附件/挂载所属对象；inline 必须通过编辑正文移除，不清其他文档引用                                                                                                                                                                                                                                                                                                                                                   |

正文保存的 attachments 为 `{mountIds:[id...]}`；inline 引用从 Markdown 解析，客户端额外传值不能扩大绑定。引用差异、正文、版本、@和通知同事务。字段清空显式传 null，未传表示不改；空字符串不冒充 null。任务当前归属变更仍受执行态/目标迭代开放规则；需求移动引起的任务跟随通过 move-iteration 执行，任务/需求重开的归属对齐通过各自 reopen 执行，不开放通用批量编辑。

## 6. 迭代、工时与报表（REQ-014/017）

| 方法 / 路径                                     | 输入 → 输出                                                                       | 规则                                                                                                                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET/POST `P/iterations`                         | 列表 / name,goalMd,plannedStartDate,plannedEndDate,attachments →Iteration         | 项目成员读、PM 创建；初始 planned                                                                                                                                                                                               |
| GET/PATCH/DELETE `P/iterations/{id}`            | 详情 / version+计划字段 / version                                                 | PM 写；completed 只读；仅从未开始且无任务、无需求 planned 可删除；即使曾有对象后已移空仍可删，原范围事件保留稳定迭代 ID，不以外键阻断；详情返回需求/任务计数                                                                    |
| POST `P/iterations/{id}/start`、`/reopen`       | version →Iteration                                                                | PM；先锁同一项目行，再锁定当前读active迭代，已有active返回409；重开新段，不拉回结转的任务或需求                                                                                                                                 |
| GET `P/iterations/{id}/close-preview`           | →version,summaryHash,需求完成/未完成/剩余、任务完成/取消/剩余、工时口径           | PM；只读确认依据，不修改状态                                                                                                                                                                                                    |
| POST `P/iterations/{id}/close`                  | version,summaryHash,confirmCarryOver=true →Iteration,closeSnapshotId              | PM；锁项目后重算确认依据，变动409 CONTEXT_CHANGED；快照及全部快照任务/需求has_close_snapshot=true、该迭代内未完成需求及全部执行态任务移出（含无需求任务，不改需求/任务状态）、完成/取消需求与终态任务保留、迭代状态/事件同事务  |
| GET `P/iterations/{id}/burndown`                | closeSeq? →本段或历史曲线/口径                                                    | 成员；closed 曲线来自不可变快照，当前无未来实际点；单位仅任务数                                                                                                                                                                 |
| GET `P/iterations/{id}/closes`、`/closes/{seq}` | →关闭记录列表/不可变快照                                                          | 成员；快照含需求与任务计数/清单；不提供编辑/覆盖/版本比较                                                                                                                                                                       |
| GET/POST `P/time-entries`                       | 区间/taskId/userId/nonTask?（taskId 与 nonTask=true 互斥） / taskId?,userId?,workDate,hours,note →TimeEntry | 普通仅本人；PM 可维护本项目其他成员；历史成员可修正旧工时，不能借此恢复项目资格                                                                                                                                                 |
| PATCH/DELETE `P/time-entries/{id}`              | version+workDate/hours/note/taskId/userId? / version                              | 按本人窗口/管理权；明确条目而非网格合计；改日/成员同时更新两边日合计                                                                                                                                                            |
| GET `T/my-time/policy`                          | projectId? →today,timezone,stepHours,dailyMaxHours,editWindowDays,canManage,projectArchived                 | 正常组织成员读取最小工时策略；指定项目时实时重验内容访问、管理能力及归档；不包含组织设置或 AI 配置                                                                                                                              |
| GET `T/my-time`                                 | startDate,endDate（含起止最多7个自然日）,projectId?,offset?,limit? →本人周格/汇总                           | 只当前组织本人，包含有权只读归档项目；无其他成员查询参数；行包含 projectName/projectArchived/taskTitle/taskCode，沿当前访问过滤后批量补充；项目/任务行分页，日/周总量不受当前页影响；任意日期范围使用time-entries/time-summary  |
| GET `P/time-summary`                            | startDate,endDate,taskId?,userId? →区间投入/整个任务累计偏差/投入参考口径         | 普通不可指定其他 userId 或 groupBy=user；成员维度仅 PM。取消/无估算/非任务投入分列，无估算桶deviationApplicable=false；成员筛选时累计任务集合按全部历史参与工时去重，selectionBasis=member_historical_entries，不随所选区间缩小 |

迭代关闭预览是现有危险操作确认依据，不新增审批状态；已归档优先拒绝。预览与快照分别给出需求完成/取消/未完成/剩余和任务完成/取消/剩余；需求完成率=done/(关联需求数-cancelled)，分母0显示不适用；需求完成率不进入燃尽，燃尽单位仅任务数。工时统一名为“日期范围内任务累计工时”：当前/快照任务集合、执行段覆盖日历闭区间、统计截止前已记录明细按 id 去重。响应/关闭 JSON 带 timeBasis=task_work_date_range、dateRange、statsAsOf、nonExclusive=true、timezone。不同执行段/迭代可包含同条工时，不返回跨段相加总投入；上午4h/下午再2h同日重开显示4h/6h，项目当日仍6h。

## 7. AI 业务能力与周报（REQ-005/006/007/009）

| 方法 / 路径                                   | 输入 → 输出                                                                                  | 规则                                                                                                                                                                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `T/ai/availability`                       | →三能力可用状态/可公开失败原因                                                               | 正常成员；不返回提供商地址、Key、管理员设置                                                                                                                                                                                                                                                 |
| POST `P/requirements/{id}/breakdown-requests` | sourceVersion,selectedPrds,messages[1..20] + Idempotency-Key →requestId,sourceVersion,answerMd,questions,drafts,assessment,sources | 成员；对话最后一条必须为用户消息；每轮返回回答与可选的完整草稿集合（0–8）；输入预算先检查；不创建任务；临时结果不持久化 |
| POST `P/requirements/{id}/confirm-breakdown`  | requestId,sourceVersion,tasks[1..8],confirmCompletedRequirement? +新确认幂等键 →createdTasks | 源版本/作用域/请求未失效/开关有效；源取消/变更拒绝；创建任务继承需求的当前迭代，需求未排期时任务也为未排期；沿用手工创建的同项目/开放迭代校验，不接受与需求不一致的 iterationId，需求仍属 completed 迭代时拒绝；全部任务、confirmed_at与幂等结果同事务；不同键重复确认409 ALREADY_CONFIRMED |
| POST `P/weekly-report-requests`               | periodStart,periodEnd + Idempotency-Key →requestId,status,reportId?                          | 成员；同步受预算等待，重复处理中202，成功200；未来日期/超预算先拒绝；无事实200 status=empty，不调模型                                                                                                                                                                                       |
| GET `P/weekly-report-requests/{requestId}`    | →processing/success/failed/invalid,reportId?,errorCode?                                      | 仅原发起人且仍有项目权；过期条件失败；其他成员从成功历史看报告，不读他人处理中请求                                                                                                                                                                                                          |
| GET `P/weekly-report-requests/by-key/{key}`   | →同上或404                                                                                   | 为首次 POST 网络不明时用原键回查；只匹配本人 weekly_report，未知键不自动发新请求                                                                                                                                                                                                            |
| GET `P/weekly-reports`、`/{id}`               | →历史列表/共享统计+叙述+生成口径                                                             | 项目成员；每条保存生成时间/区间/时区、模型名、AI需核对标记，无个人明细                                                                                                                                                                                                                      |
| DELETE `P/weekly-reports/{id}`                | →204                                                                                         | 创建者或 PM；审计；请求不被删除、重放不再生成，回查 success+resultUnavailable=true                                                                                                                                                                                                          |
| GET `P/risks`                                 | →规则风险及dataAsOf                                                                          | 成员；排除取消/归档，规则不调用模型，无人工关闭/忽略状态                                                                                                                                                                                                                                    |
| POST `P/risk-advice-requests`                 | riskType,subjectId?,dataAsOf + Idempotency-Key →requestId,advice,basedOn                     | 成员；仅选中风险必要输入；工时风险未授权外发时禁用建议，规则仍可读；临时结果离页不存                                                                                                                                                                                                        |

周报响应的 requestId 是 ai_requests.id，reportId 由 weekly_reports.ai_request_id 唯一索引反查；成功但报告已删除时返回 resultUnavailable=true，不再调用模型。weekly_reports 不另存外部请求键，AI 请求不存反向报告指针。错误外壳的 requestId 始终是 HTTP 追踪号，AI 错误另用 aiRequestId 扩展，防止混淆。

周报 status=empty 为未发生供应商调用的即时结果，不写成功 AI 历史。拆解/风险成功但响应丢失时不从数据库恢复正文，同键不得重调，返回409 TEMPORARY_RESULT_UNAVAILABLE，用户明确新操作才用新键；不增加持久草稿。周报失败 HTTP 返回错误外壳且带 aiRequestId 扩展，回查 GET 的失败状态是正常读取响应，不是用200包装失败命令。

风险 POST 不接受客户端完整风险描述/整项目任务列表作为外发输入；后端按当前有权风险重新聚合并标生成依据。拆解 tasks 字段逐项沿 TaskCreate，生成阶段默认不指定其他项目/成员/迭代；用户确认编辑也不能绕过同项目规则。

## 8. 工作台、搜索、通知、审计及导出（REQ-008/012/013/016）

| 方法 / 路径                                           | 输入 → 输出                                                               | 规则                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| GET `T/workbench`、`T/my-tasks`                       | →四组各5条/有效需求/最近动态；或本人全部未完成游标列表                    | 默认排除终态/归档，全部入口包含更远日期；源读取仍验项目资格                    |
| GET `P/dashboard`                                     | →完成率/状态分布/负载/工时/偏差/动态/风险                                 | 同一数据口径；普通成员的工时部分不含个人维度，任务数负载不冒充个人工时         |
| GET `T/search`                                        | q,type?,cursor?,limit? →List<SearchHit>                                   | 需求/任务/评论，当前有权项目；标题/状态/摘要不泄露软删/失权源；参数化/转义LIKE |
| GET `T/notifications`、`T/notifications/unread-count` | type/unread筛选 →列表/数量                                                | 本人当前组织；失权/源删只占位，不返回旧标题/正文/可用深链                      |
| POST `T/notifications/{id}/read`、`/read-all`         | →204                                                                      | 本人；read_at 不改回空，仅当前组织，不重复触发业务通知                         |
| GET/PUT `T/notification-preferences`                  | →类型开关 / 本人类型开关 →生效偏好                                        | 本人；个人已设优先，组织默认后改不覆盖                                         |
| GET `T/audit-logs`                                    | 时间/action/actor筛选 →列表                                               | OA；只本组织元数据，无密码/token/Key/业务正文，不提供额外审计导出              |
| GET `P/exports/requirements.xlsx`、`/tasks.xlsx`        | 沿对应列表筛选（limit仅为批大小、默认100/最高100，不接列表cursor） →Excel文件流 | 项目成员；查询/导出作用域一致；首字节前验权限，单元格字符串不解释为公式       |
| GET `P/exports/time-entries.xlsx`                      | 区间/成员/任务筛选（同样按批读取） →Excel文件流                                 | 仅 PM；普通成员直接拒绝，不因能看项目合计而获得导出明细                        |

通知未读数只统计本人的通知记录，源不可用仍可读占位，但不返回源内容；退出项目后也不能从搜索/铃铛恢复标题。导出为逐批当前数据（X-Export-Consistency: live-batched），不承诺全程不可变快照；源单元格 JSON 序列化 UTF-8 累计与生成 XLSX 文件分别为 5MiB 硬上限，生成期间失权则中断。分批读取后在有界内存生成工作簿，不在事务内等待客户端；传输失败中断下载，前端不把部分 Excel 文件当成功；不建立后台导出队列。

## 9. AI 管理设置（REQ-009）

| 方法 / 路径                            | 输入 → 输出                                                                                                 | 规则                                                                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET/PATCH `T/ai/settings`              | →总开关/外发/额度/version；或 version+字段 →生效设置                                                        | OA；额度非负0禁新调用；开启须有效能力，关闭使相关请求失效                                                                                                |
| GET/POST `T/ai/providers`              | →列表 / name,baseUrl,apiKey,timeoutSeconds,enabled →摘要                                                    | OA；超时整数1～60，API以秒，数据库timeout_ms换算；Key响应只 hasApiKey                                                                                    |
| PATCH/DELETE `T/ai/providers/{id}`     | version+字段 / version                                                                                      | OA；空 apiKey 保留旧值，替换显式填；关闭列受影响能力，绑定中拒删；历史调用不级联删                                                                       |
| POST `T/ai/connection-tests`           | candidateBaseUrl,candidateApiKey? 或 providerId/version,model,timeoutSeconds +键 →latency,status,errorCode? | OA；候选不落配置，Key只内存，内部connection_test计量并受额度/部署出网限制                                                                                |
| GET/PATCH `T/ai/features/{feature}`    | →启用/模型/参数/模板/version；或 version+白名单 →生效值                                                     | feature仅 breakdown/weekly_report/risk_advice；provider须本租户启用；未知变量/非法参数拒绝                                                               |
| GET `T/ai/features/{feature}/template` | →builtInTemplate,effectiveTemplate,variables,readOnlyConstraints,isCustom                                   | OA；isCustom由prompt_template是否非空派生，不单独持久化布尔值；默认随构建只读；恢复按钮只本地填入，保存传 promptTemplate=null 清覆盖，不另设立即还原接口 |
| POST `T/ai/features/{feature}/preview` | 本次模板文本 →虚拟示例                                                                                      | OA；只有固定虚拟数据，不读真实项目、不调模型/计量                                                                                                        |
| GET `T/ai/usage`                       | month,feature? →调用/尝试次数、成功率、实际/估算token、组织额度剩余                                         | OA；三能力/测试分类展示，组织总量不随能力筛选缩小配额口径                                                                                                |

不提供任意 headers/脚本/参数JSON、模型广场、自动路由或自建能力；关闭开关/提供商/外发权限需确认受影响范围，开关操作与在途失效同事务。普通模型参数修改只影响后续调用，不把在途换成新配置。

## 10. 文件与部署端点（REQ-010/015）

| 方法 / 路径                         | 输入 → 输出                                | 规则                                                                                                                                                     |
| ----------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `P/attachments`                | multipart:单个 file →临时 Attachment       | 成员/项目可写；实际20MiB；先检测/意图再上云；归档/停用/撤权令相关 temp 意图 deleted，即使恢复也拒绝旧请求完成/绑定（409 UPLOAD_INVALIDATED），需重新上传 |
| GET `P/attachments`                 | documentType,documentId →正式附件/引用列表 | 成员；来源文档有效；不列未完成上传与其他人临时文件                                                                                                       |
| GET `P/attachments/{id}/content`    | →应用代理内容流                            | 每次鉴权；临时本人/正式有效绑定；不返回七牛签名或302，不公共缓存                                                                                         |
| DELETE `P/attachments/{id}`         | →204                                       | 上传者或PM；仍被正文引用拒删；无引用才逻辑删除/排清理。可读归档文件不能删除                                                                              |
| GET `/health/live`、`/health/ready` | →最少进程/DB状态                           | 部署探针，细节不向公网暴露；七牛/模型不可用不误报进程死亡                                                                                                |

云连通诊断、平台管理员初始化/恢复、演示seed、迁移、备份恢复为受保护运维命令，不新增面向浏览器的通用执行/数据库/任务 API。实际命令随初始化建立，当前已提供seed、Compose及运行恢复说明，实际Docker/MySQL8.4、多副本和恢复演练证据见[运行交付](changes/runtime-delivery.md)。

上传返回不得把 deleted 意图改回 temp/active；原到期补偿任务和迟到成功删除都保留，同 Key 幂等处理，未完成上传不因提前探测不存在而结束最终清理。

## 11. 契约验证与同步

每个 Controller 导出稳定 operationId、请求/成功/错误响应 schema、access/CSRF约束；OpenAPI 中明确 202/204/流式响应，生成器不能把文件下载当 JSON。API 名称变化同步本文、DTO/Controller、导出与调用，不另手写前端业务类型。

验证优先四类：同作用域成功与越权/归档拒绝；旧版本/非法状态/同键异参；DB持久化与并发；模型/云错误的真实HTTP映射。所有17个REQ的模块与验收映射见 architecture §8，字段长度/数量/枚举在实际 Zod schema 中实施并导出；端点覆盖与生成契约核对见接口清单；全量后端回归、性能、UI和外部真实联调分别记录，不能互相替代。

## 12. v1.1编码助手接入（组织令牌与任务回写）

[V11-16方案](changes/developer-assistant-v1.1.md)改用组织级个人令牌。REST增加本人组织令牌 GET/POST `T/developer-tokens`、DELETE `T/developer-tokens/:id`；组织设置增加 developerAccessEnabled（默认false）。`/api/mcp` 是独立组织令牌认证的原始JSON-RPC响应，不套REST外壳；当前注册27个工具：15个只读与12个写入（含测试租约续租），其中 `get_tenant_context`、`list_my_projects`、`list_my_defects` 为组织级工具（不接受 projectId，组织一律取自令牌；`list_my_defects` 再按本人 active 项目成员资格限定结果），其余工具的 projectId 由会话选定并实时校验资格；仓库绑定 `.aiflow.json` 自本轮起为可选缓存。详见[接入精简](changes/developer-onboarding-simplify.md)。回写复用既有状态/评论事务内入口，原子提交完成记录；输入与失败语义见[回写记录](changes/developer-assistant-writeback.md)。实际契约由Controller/Zod生成，[开发记录](changes/developer-assistant-implementation.md)与[使用说明](../web/docs/developer-access.md)单列验证范围。没有任务/需求通用Patch、删除、取消、重开、改派或迭代关闭工具；测试批次可按既有规则取消，JSON-RPC id不替代业务幂等键。


### MCP 按需讨论读取（2026-11-02）

新增 `list_comments` / `list_status_history`，共用输入 `{projectId,documentType,documentId,limit?,cursor?}`；documentType 为 requirement/task/defect，limit 默认20、范围1～100。评论复用 commentsQuery，状态历史复用现有三类 history 服务，均返回 `{dataAsOf,data:{items,total,pageInfo:{hasMore,nextCursor}}}`，按时间/ID倒序；游标限原工具/项目/类型/对象。对象不存在或无权明确失败，不把不存在解释为零条记录。评论不含已删除正文，附件仅引用；历史仅状态转换，缺陷额外保留 resolution/reasonMd/source。详情响应不默认附带两类列表，沿原1MiB预算及响应前资格重验。

`heartbeat_my_test_run` 为非只读、非幂等写操作，使用写结果包装；无幂等键，重复调用仅在同一有效认领下续租。元数据不替代服务端实时授权。无新增REST/迁移；详细边界与验证见[变更](changes/mcp-discussion-history.md)。

### MCP 规划任务创建（2026-11-02）

新增 `create_requirement_tasks`，输入 `projectId/requirementId/sourceVersion/sources/expectedTasks/tasks/confirmCompletedRequirement/idempotencyKey`，来源和字段约束由 `developer-planning.dto.ts` 定义：最多50个PRD、1000项既有任务版本、每批1～8项任务、整份100KiB。任务仅title/descriptionMd/priority/estimateHours/assignment（unassigned或me）；状态todo、迭代继承需求。原子复用任务创建服务及审计/历史/通知，不借用平台AI请求或普通JWT入口。需求、全任务集合、采用PRD变化拒绝，批内及非取消任务标题按NFKC/trim/小写去重。来源验证在新请求执行时进行；原键原参重放经过实时授权与对象存在性检查，返回原 `{createdTasks}` 快照及 `replayed`，需回读当前详情。键绑定当前令牌，不可换键/版本绕过冲突。已完成需求须显式confirmCompletedRequirement，其他状态/迭代限制复用原规则。独立规划Skill、同批回滚和真实验证见[本轮变更](changes/openspec-planning-skill.md)，无新增REST/迁移。

## 需求资料 API 增量

新增接口草案与错误语义见 [方案 §6](changes/requirement-resources-ai-analysis.md#6-接口草案)。Controller/Zod → OpenAPI → Web 生成类型链保持不变；按切片导出实际已实现端点。

## AI 综合拆解增量（2026-10-30）

generateRequirementBreakdown 增加 selectedPrds 数组（resourceId与contentRevision），省略/空即无PRD；成功响应含 assessment/questions/sources/contextHash/staticPrototypeOnly，drafts为0–8；确认body仍只收任务创建字段，仍须选1–8条。契约来源为Controller/Zod，见 [变更](changes/requirement-breakdown-context.md)。

对话式拆解（2026-11-02）将同一接口的输入改为 `{sourceVersion,selectedPrds,messages}`，用户消息≤20000字符、最多20轮；成功响应新增必填 `answerMd`（首字段，供流式预览），drafts仍为0–8且表示“本轮改变计划时的完整集合”，未改变计划时可为空。流式preview改为 `{type:"preview",text}`。`answerMd` 与历史消息属于AI请求输入，不在 `requestParamsJson` 保存正文，只存 `historyHash`；确认接口及任务创建规则不变。见 [对话式拆解](changes/requirement-breakdown-conversation.md)。

Excel 响应 MIME 为 `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`，Content-Disposition 使用对应 `.xlsx` 文件名；三条原 `.csv` 路由被 `.xlsx` 替换，operationId 后缀为 `Excel`。无数据库迁移。

V11-16收尾补齐 `get_requirement_context` 的 `taskLimit`（1～100、默认20）与 `taskCursor`，沿既有任务列表游标绑定需求/项目，支持继续读取含其他负责人在内的关联任务；不扩大写权限，也不新增REST。见[收尾记录](changes/developer-assistant-completion.md)。

## V11-07 验收标准字段增量（2026-10-30）

POST/PATCH P/requirements及完整Requirement响应增加acceptanceCriteriaMd；创建/更新可选，字符串或null，单份100KiB UTF-8。PATCH省略保持原值、null清空，共用version/实时写授权；列表摘要仍不携带正文。旧创建幂等结果缺少字段时按null读取，输入未提供新字段时保持旧摘要形状。AI的requirement变量增加独立验收标准，MCP完整需求/任务上下文沿同一响应返回；标准更新后旧源版本拒绝。路径/operationId不变，仍118 paths/149 operations。契约由Zod导出并同步两端快照/前端类型，见[字段交付](changes/requirement-acceptance-criteria.md)。

## 2026-10-31 v1.1 接口增量

本节覆盖前文流式切片时期的静态数量：当前 Controller/Zod 导出 **132 paths / 165 operations**，两端快照与前端生成类型同源；历史接口盘点不代表本轮证据。新增仍使用 ApiEndpoint/ApiRawEndpoint、原全局身份及错误规则。

| 路径 | 操作与约束 |
| --- | --- |
| `P/labels` | GET 项目成员读取（items/total/canManage）；POST 有内容访问权的管理者创建，Idempotency-Key，201。 |
| `P/labels/{id}` | PATCH 名称/颜色与 version；DELETE query.version，204；归档禁止写，删除只解绑。 |
| `P/tasks/{id}/children` | GET 子项及完成/取消/估算/实际/取消工时/父直接工时汇总，最多 100；父子关系不授权跨项目读取。 |
| `P/iterations/velocity` | GET unit=tasks、basis=latest_close_snapshot_per_iteration、items（迭代 ID/code/name、closeSeq、closedAt、completedCount），最近 12 个迭代最新关闭快照。 |
| `P/weekly-report-requests/stream` | POST 原生成 Body、Idempotency-Key，200 SSE。 |
| `P/weekly-report-requests/{requestId}/cancel` | POST 本人周报请求取消，200 当前状态；成功保存后取消不撤销报告。 |
| `P/risk-advice-requests/stream` | POST 原建议 Body、Idempotency-Key，200 SSE。 |
| `P/risk-advice-requests/by-key/{key}`、`.../{requestId}` | GET 本人建议请求状态；成功临时正文不持久化，resultUnavailable。 |
| `P/risk-advice-requests/{requestId}/cancel` | POST 本人建议请求取消，200 当前状态。 |

周报原按键/ID 回查及两类普通 JSON 生成保留。SSE 帧为 started、reset、preview（结构化临时 progress）、completed（原生成结果）、error（数字 code/status/可空 AI requestId）；最终严格校验、权限复验及取消/提交竞态沿原规则。

需求/任务 create/patch 可传 labelIds（最多20、不重复、同项目），GET 列表可传 labelId 并绑定游标。响应 labels 为 `{id,name,color}[]`，兼容旧幂等缓存缺少新字段。任务 create 新增可选 parentTaskId（同项目根任务），响应为可空只读字段；PATCH 不接受改父关系。省略子项归属代表继承，显式 null 代表不关联，复用原任务创建/状态/版本规则。完整行为、迁移前提与验证见 [变更](changes/v11-remaining-development.md)。

## TC 契约规划（未导出，2026-10-31）

r2计划包括用例、依据/AI建议、导图摘要、human/ai批次及不明确标注/人工澄清。人工作业结果只由JWT本人human批次入口写；MCP强制ai，只能回写本人AI批次或对已选用例新增标注，不能写人工通过或解决标注；普通REST仍拒绝PAT，AI回写经MCP直接调用业务服务。channel/来源由服务端限制，澄清携带标注/用例版本及clarityRevision，原子幂等，不能顺带标通过。双通道结果、未澄清和不一致筛选在服务端分页前应用，导图不另存数据。

路径与协议统一见[TC接口草案](changes/requirement-testing.md#73-rest契约草案)。实施后由Controller/Zod导出两端快照再生成前端类型；本文规划不计入当前OpenAPI盘点，未改schema.d.ts。

## TC 契约交付（已导出，2026-10-31）

上节规划已实现并导出：当前快照 **154 paths / 190 operations**（较交付前166新增24条测试操作），两端 openapi.json 与 web/src/lib/api/schema.d.ts 同步再生成，openapi:check 与 api:check 通过。新增REST按草案落地：用例 CRUD/停用恢复（幂等+CAS）、依据读取/确认、生成启动/流式/回查/确认、导图摘要、批次创建/列表/详情/开始/结束/取消、人工结果上报、标注新增/解决。错误码登记1309～1314（TEST_CASE_LIMIT_EXCEEDED/TEST_CASE_TOO_LARGE/TEST_BASIS_POINTS_EXCEEDED/REQUIREMENT_HAS_TESTING/TEST_BASIS_MISMATCH/TEST_RUN_CONTEXT_CHANGED）。需求删除保护复用既有`DELETE /requirements/{id}`（409+1312）。

MCP侧十工具（list/get_test_case、get_test_run、create/claim/heartbeat/report/finish/cancel_my_test_run、mark_my_test_case_unclear）经同一业务服务与授权；测试写工具要求PAT显式`allowTestExecution`，旧令牌默认false不支持原地升级。AI回写仅MCP、人工结果仅JWT本人的通道约束未放宽。真实HTTP行为以集成测试为据（用例生命周期/基线/批次CAS/失效/澄清/删除保护6项通过）；页面未交付。


### 2026-11-02 AI 能力预算

能力 GET/PATCH 增加 contextTokens（响应 number/null，PATCH 可选正整数 1～10000000），maxOutputTokens 仍为 1～1000000，须小于有效 contextTokens；缺上下文启用/调用返回 AI_NOT_CONFIGURED，预算关系非法返回 MODEL_OUTPUT_BUDGET_EXCEEDED。无模型登记或 origin 白名单要求；URL 与生产 HTTPS 继续校验。连接测试不要求预算，使用最小输入/32 token 输出。版本、权限与在途失效沿用；契约由 Zod/Controller 导出，见[本次变更](changes/ai-feature-budgets.md)。


## 2026-11-02 公共接入教程契约

当前生成契约173 paths/213 operations。新增平台 `/api/platform/developer-client-guides` GET/POST、`/{id}` GET/PATCH，以及组织 `T/developer-client-guides` GET、`/{id}` GET，共六个操作。列表 offset/limit（默认0/20，最大100），只返回 id/type/name/enabled/sortOrder/updatedAt；详情增加 markdown。创建/更新严格接收 type/name/markdown/enabled/sortOrder，不接受 version；POST/PATCH200，重复类型409，未知变量/非法正文400。平台每次校验数据库实时平台角色，组织校验当前资格且仅可读enabled=true，停用详情404。OpenAPI与前端类型由生成命令更新。见[变更](changes/developer-guide-configuration.md)。


## SpecFlow 开发者 REST（2026-11-02）

开发者入口固定前缀 `/api/developer`，全部POST普通JSON 200及标准成功/失败外壳，`Cache-Control: private, no-store`。查询采用明确POST路径以复用既有严格JSON schema；不代表业务写入，不使用Cookie。POST `/token` 只接受组织PAT Authorization及空对象，返回 `accessToken/tokenType/expiresIn/expiresAt/userId/tenantId/personalTokenId`；其余仅接受限定用途/受众的开发者JWT，拒绝PAT和网页JWT。默认900秒且不超过PAT期限，每次实时校验父PAT和当前资格；只有有效签名/用途且当前资格有效的短期过期返回401/1002，其他认证失败1001，权限错误维持真实状态。

| 路径后缀 | 功能与输入来源 | 输出来源 |
| --- | --- | --- |
| `/context` | 本人/组织；tenantInput空对象 | tenantContextResponse |
| `/projects/query` | 本人有权项目；projectListInput | projectsResponse |
| `/requirements/query` | 项目需求；requirementsInput | requirementList |
| `/requirements/context` | 需求/验收/显式PRD/任务页；requirementInput | requirementContextResponse |
| `/tasks/context` | 任务及关联上下文；taskInput | taskContextResponse |
| `/tasks/query` | 本人任务；myTasksInput | myTasksResponse |
| `/comments/query` | 按需评论；documentPageInput | commentsResponse |
| `/status-history/query` | 按需状态历史；documentPageInput | historyResponse |
| `/requirements/tasks` | 已确认的1～8任务原子创建；createRequirementTasksInput | planningCommit及replayed |
| `/tasks/state` | 本人执行态更新；updateMyTaskInput | taskWriteResponse |
| `/tasks/complete` | 本人完成及交付记录；completeMyTaskInput | taskWriteResponse |

输入直接复用既有DTO，响应由developer-rest.dto.ts组合业务schema；OpenAPI及Web生成类型同步，不手写公共接口清单。查询受既有重查询准入、最终资格重验、1MiB业务响应预算和PRD超时约束；写入由原用例事务保证权限、归档、来源、版本和幂等，短期JWT换新不改变PAT幂等身份。Skill及包内脚本见[实施记录](changes/specflow-skill-implementation.md)，现有MCP保留27工具。


## SpecFlow 本人缺陷增量（2026-11-03）

沿用开发者专用JWT、POST JSON/标准外壳和no-store，新增四个 `/api/developer/defects/*` 操作：

| 后缀       | 输入                                                                                 | 输出/约束                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `/query`   | myDefectsInput：status数组/limit/cursor；不接受projectId                             | myDefectsResponse；跨当前组织有权活动项目、仅当前负责人本人，默认不含已修复/关闭                          |
| `/context` | getDefectContextInput：projectId/defectId                                            | defectResponse，含复现/预期/实际/环境、来源及修复摘要；按当前项目资格读取                                 |
| `/state`   | developerDefectStateInput：项目/缺陷/version/key及to/resolution?/reasonMd?           | defectResponse；仅in_progress/waiting_design，设计待决须明确结论和说明                                    |
| `/fix`     | developerDefectFixInput：项目/缺陷/version/key及result/summaryMd/checks/可选提交证据 | defectResponse；fix_available须1～20项全部passed，最多更新已修复（ready_for_retest）；not_fixed不推进状态 |

写入复用既有缺陷服务，事务内按现有project→idempotency→defect锁顺序校验当前负责人，原请求重放也校验；哈希绑定原PAT身份而非短期JWT。返回原提交快照，客户端必须回读当前状态。修复摘要保存“已修复；AI测试通过（客户端自报），等待测试人员人工复测，尚未关闭”及真实检查，未提供链接仍展示摘要。个人令牌关闭在业务服务拒绝，旧MCP update_my_defect_work输入不再接受closed；普通网页人工权限不变。状态码值不变，仅中文显示改为已修复。实际DTO/生成契约及验证见[变更](changes/specflow-defect-workflow.md)。


## SpecFlow 需求创作增量（2026-11-09）

沿用开发者专用 JWT、POST JSON/标准外壳和 `Cache-Control: private, no-store`，新增三个操作：

| 路径后缀 | 输入 | 输出/约束 |
| --- | --- | --- |
| `/requirements` | `createRequirementInput`：projectId/title/descriptionMd?/acceptanceCriteriaMd?/priority?/iterationId?/idempotencyKey | `requirementResponse`；创建草稿需求，复用原创建事务、业务编码、审计和项目写入资格 |
| `/requirements/resource-uploads?projectId=&requirementId=&category=` | multipart 单文件；category 为 prd/prototype | `attachmentSchema`；临时附件，PRD 为 ≤1MiB `.md`，交互稿为 ≤5MiB `.html`，用途由路由决定 |
| `/requirements/resources` | `createResourceInput`：projectId/requirementId/category/name/attachmentId/treeVersion/idempotencyKey | `resourceMutation`；复用需求资料创建，校验附件用途、当前 treeVersion、单类别上限和作者权限 |

`specflow` 新增 `specFlow-author`：对话生成需求字段、一份 PRD Markdown 和一个自包含 HTML，预览确认后创建需求并逐个挂载。单份 PRD/单个 HTML 只约束本次 AI 产出，平台仍允许手工保存多份资料。实际验证见[变更](changes/requirement-authoring-skill.md)。
