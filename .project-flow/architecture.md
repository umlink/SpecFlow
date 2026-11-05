# AIFlow 技术方案

> 当前实现说明（2026-10-30）：以下保留原架构决策及其阶段记录，业务模块和需求资料/综合拆解已有代码。当前实现、真实剩余项及历史验证边界以[交付状态](changes/delivery-status-sync.md)和[进度](progress.json)为准。

- 修订：architecture r6，2026-10-28；输入为 spec r14 / design r6、data-model r6 及 backend-tooling r5；上版见 [r5](history/architecture-r5.md)。
- 范围：v1 技术设计与结构修正；SRC-023 同步已初始化的新版本。已存在最小应用与存活探针 OpenAPI；开发库已按35表应用首个Prisma迁移并接入共享PrismaService；业务模块、部署和云联调尚未完成，见 [数据库初始化](changes/database-bootstrap.md)。
- 工作区状态：web/server 已出现 package.json 与工程初始化文件，进度/实际运行证据由 [工程初始化变更](changes/framework-bootstrap.md) 维护；本轮仅核对产品契约，不重跑或接管工程初始化。实际 Git 查询均回溯工作区根，与两独立仓库的目标布局有差异；保留现有文件/暂存区，不擅自拆仓或迁移历史。
- 权威顺序：业务以 [spec](spec.md) 为准；本方案确定模块和关键机制，[API 契约](api-contracts.md) 确定 HTTP/字段，[数据模型](data-model.md) 确定逻辑持久化；生成 DTO/OpenAPI/Prisma 时必须一并核对，不能用某个技术文档改变产品规则。
- 开发入口：[简单 SDD](development.md)、[前端规范](../web/docs/development.md)、[后端规范](../server/docs/development.md)。原数据模型评审缺口已收口至 [data-model](data-model.md) 与本文档。

## 1. 系统形态与边界

React SPA + NestJS 模块化单体；两个以上同构 server 副本共享单主 MySQL 与七牛私有 Bucket。定时任务运行在 server 内，由 MySQL 领取；模型由 server 通过已配置 OpenAI 兼容地址调用。普通业务无需 AI/七牛配置也能运行。

```mermaid
flowchart LR
  U[浏览器 React SPA] --> N[Nginx 同源 HTTPS]
  N --> W[静态 web 构建产物]
  N --> A[NestJS 副本 1]
  N --> B[NestJS 副本 2 至 5]
  A --> D[(MySQL 8.4)]
  B --> D
  A --> Q[七牛 Kodo 私有空间]
  B --> Q
  A --> M[租户配置的模型服务]
  B --> M
```

浏览器不直连模型/七牛，不获得存储签名地址。只保留薄 SDK 适配，不引入 Redis、BullMQ、Python 服务、RAG、WebSocket、CQRS、通用 Repository 或工作流引擎。数据库单主是当前可用性边界，多个应用副本不代表数据库高可用。

## 2. 模块、目录与依赖

下表是职责边界，目录随用例建立，不按表生成模块。Controller 只处理 HTTP，Service 持有业务规则，基础设施封装 SDK/数据库；默认直接注入 PrismaService。

| 后端模块 | 所有权与公开能力 | 主要依赖 |
| --- | --- | --- |
| identity | 注册、登录、refresh 轮换、退出、改密、全局恢复；users/refresh/reset/登录计数 | database/config/access/audit |
| workspace | 组织生命周期、租户设置、邀请/Owner、项目与成员/区间；成员撤权的事务编排 | access、work-items 的负责人清理能力、ai 的请求失效能力、audit |
| work-items | 需求/任务/迭代、状态与范围历史、同项目单 active 事务、关闭快照；归属与关闭紧密耦合放同模块 | access、attachments 的引用校验/同步、notifications/audit |
| timesheets | 工时明细、成员日合计、本人/管理维度校验、精确工时聚合 | access、只读的同项目任务/状态关系、audit |
| insights | 工作台、搜索、仪表盘、规则风险和确定性统计；不通过 AI 算数 | access、已授权 SQL 查询；不反向依赖 ai |
| reports | 历史报告读取/删除、不可变统计保存；不自行调用模型 | access、notifications/audit |
| ai | 三能力配置/模板、连接测试、生成编排、请求/attempt/月用量；调用 work-items 确认任务、reports 保存周报 | access、work-items/insights/reports 公开用例、模型适配 |
| attachments | 上传意图、临时/正式引用、鉴权取流、逻辑删除与补偿 | access、七牛适配、jobs/audit；不导入 work-items |
| notifications / audit | 接收矩阵/个人偏好、同事务写通知；脱敏审计及授权读取 | access/database；不导入业务模块 |
| jobs | 领取/回收任务、类型化处理器、执行记录；非用户任务中心 | database；通过 DI 注册具体业务处理器，业务模块不反向依赖运行器 |

Access/Config/Database 是小型基础 Provider，不是新业务平台；Access 只验证当前身份/作用域，不负责每种业务状态。SDK 适配位于 infrastructure，不能替业务决定权限或外发字段。依赖保持单向：workspace 可编排 work-items/ai，后者用 Access 读取当前资格，不反向调用 workspace；AI 调 reports，reports 不调 AI。文件引用服务接受已锁定并验证的文档上下文，文档保存者负责对象存在/可编辑，附件服务负责文件/引用，不形成循环导入。

跨模块原子用例由一个明确的 Service 管理事务，传入只在本次调用有效的 Prisma TransactionClient；被调服务复用自己的校验函数，不自行嵌套事务或绕开规则。领域历史/引用与业务写同事务，不通过进程内事件监听“稍后补写”。

### 前端组织与页面

入口与目录沿既有前端规范：main.tsx 挂载，app.tsx 装配单一 QueryClient/RouterProvider；features 按 auth/workspace/projects/work-items/iterations/timesheets/insights/reports/ai-settings 等实际页面建立。普通业务组件最多向下依赖 shared，跨 feature 仅从明确公开接口复用。

| URL 层级 | 页面与上下文 |
| --- | --- |
| `/login`、`/register`、`/invitations/accept`、`/password-reset` | 全局账号与一次性 token；不依赖正常组织 |
| `/organizations`、`/platform/tenants`、`/platform/account-recovery` | 组织选择/不可用说明、平台生命周期/恢复；平台没有业务读取页 |
| `/t/:tenantId/workbench`、`/projects`、`/my-time`、`/notifications`、`/search`、`/settings/*` | 后五项均在 `/t/:tenantId` 下；组织设置仅管理者，个人偏好本人可设 |
| `/t/:tenantId/projects/:projectId/{overview,requirements,tasks,iterations,risks,reports,time,settings}` | 项目各页；需求/迭代/报告可下钻 id；项目基本管理布局与业务内容布局分开授权 |

任务详情沿 `?taskId=<id>` 可全屏弹窗；保留原页筛选/分页，直达链接可恢复详情，关闭只清 taskId。菜单与路由同源元信息，客户端能否操作只用于反馈，服务端逐次决定。

服务端状态只在 TanStack Query；筛选/分页在 URL；表单 RHF；Zustand 仅短期 UI。Query key 含 tenant/project/筛选/数据维度，切换取消旧请求、隔离缓存，403 清除受限数据但不退出全局账号。网络/5xx/409 保留表单；看板冲突回滚到服务端状态，不回放旧命令。AI 使用 mutation，不在 Effect/进入页面时自动调用。

## 3. 身份、作用域与 HTTP 契约

完整资源、字段、校验和错误见 [API 契约](api-contracts.md)。前后端单一生成链：后端 Zod 4 schema/Controller → NestJS 12 原生 Standard Schema 输入校验/响应序列化 → Swagger 12/OpenAPI 3.1 → server/openapi.json → web 生成 schema.d.ts → openapi-fetch。最小存活探针已按此链路生成，业务 API 文档仍为实现输入；生成物通过命令更新。

- 邮箱与用户名统一 trim + lowercase 后存储、唯一校验和查询；用户名为 1～64 字符，禁止 @ 和内部空白。identifier 含 @ 仅查 email，否则仅查 username，不做 OR 兜底；邀请邮箱、平台账号初始化和恢复查询共用该规则，不修改密码内容。
- access JWT 15 分钟，包含 sub、tokenVersion、sid=refresh family、可选 tenantId；refresh 为随机令牌，哈希存库、7 天并轮换。access 仅内存，refresh 仅 HttpOnly/Secure/SameSite Cookie。无组织账号能使用全局路由；业务路径 tenantId 必须等于已签发作用域且资格有效，不能仅信 URL 或旧角色。
- 每次请求验证签名/期限、用户当前状态/版本、session family 是否有效；租户/项目当前资格实时验证。切换组织重新签 access，不撤销其他组织全局账号。Cookie 自动发送的 refresh/logout/改密等写操作验 Origin 和 CSRF；生产同源，开发仅允许明确 web origin，不反射任意 origin。
- 退出撤销当前 family；改密锁用户行，递增版本、撤销旧 refresh，给当前请求签出新版本凭据；恢复一次性 token 使用与全部会话撤销同事务，必须重新登录。刷新与改密/恢复用同一用户行串行，禁止撤销后签出旧后继。正常改密/恢复/全局停用同时撤销全部未使用恢复链接；新签发恢复链接先撤销旧未使用链接，均锁同一用户行再锁令牌。失败不盲目重试原写操作。
- 跨标签刷新在认证请求层用同源 Web Locks 的固定锁名串行，锁覆盖网络响应/Set-Cookie 完成；登录、退出、改密等改 Cookie 操作也进入同一锁。排队后使用浏览器最新 Cookie，不保存/重用捕获的旧 refresh 值。每页在锁内读取本页当前 tenantId，refresh 显式请求该作用域且服务端实时验权；不能采用其他标签最后选择的组织。access 仍仅本页内存，不跨标签广播。
- BroadcastChannel 只传“退出/凭据已改变”的非敏感事件；退出使其他页清受限状态，改密使其他页保留输入但重新登录，不发送 token 或正文。single-flight 仅覆盖单页还不够；目标浏览器须在初始化验证 Web Locks/BroadcastChannel 能力，缺少互斥能力时明确限制为单认证标签，不退回各页独立轮换。网络结果未知时不自动再发 refresh，不自动清 Cookie/登出；明确恢复/真实重放的 401 才结束会话。后端保留已轮换令牌重放撤 family，不新增宽限窗、可回放明文令牌或分布式锁服务。
- member 邀请签发/重建/接受及成员停用/移除都先锁 tenant 再锁目标资格/邀请；同邮箱 member 只允许最新 pending 有效。正常成员邀请 409 ALREADY_MEMBER，disabled 403 MEMBERSHIP_INACTIVE（请显式恢复）；移除/停用原子撤销其全部 pending member 邀请。removed 只凭之后新签发链接按 member 重入，不恢复项目资格；并发接受先成功则随后移除仍撤权，移除先成功则旧邀请拒绝。
- 每个 Service 显式接收 ActorContext，singleton 不保存可变 user/tenant。读 ID 的查询绑定 tenant/project；平台只读生命周期、汇总用量和平台审计，不用管理员 bypass 查询业务。
- Owner/Admin 未加入项目仅能管理基本信息/访问资格；项目统计、任务、工时、文件和 AI 都需项目成员身份。撤权影响预览没有内容权时不暴露业务标题/明细；需逐条交接先显式加入，归档安全清空/交接只执行 B-09 例外并审计。

## 4. 数据与事务机制

数据库沿 [数据模型](data-model.md)：35 张逻辑表，UUIDv7 CHAR(36)、UTC DATETIME(3)、日历 DATE、精确 DECIMAL、VARCHAR + Zod 枚举。保留 project_member_periods 还原成员历史；单进行中迭代统一锁 projects 行后锁定读 iterations 当前状态，不增加守卫表。

### 4.1 五条并发规则

1. **旧内容冲突**：可编辑对象带 version，更新匹配 id/tenant/project/version，成功 version+1；同一事务先验前置权限/归档和状态，失败区分 403/404/409。状态动作不能直接 Patch 任意 status。
2. **工时日上限**：先按唯一键原子建立日合计行，再锁行；跨项目新增、改日、改成员、删除都与明细同事务。多日按 tenant/user/date 排序锁定，扣旧后检查新值；删除减少总量不因新步长/降低上限被拒。业务总量不跨租户。
3. **迭代一致性**：开始/重开/关闭都先锁同一 projects 行，再以 SELECT … FOR UPDATE 当前读检查 active 迭代，不能用此前普通 SELECT 的可重复读快照；已有 active 拒绝开始/重开。再锁涉及迭代→按 id 排序需求→按 id 排序任务；关闭写不可变快照并将其中全部任务/需求 has_close_snapshot 置 true，该迭代内未完成需求及全部执行态任务移出（含无需求任务）、完成/取消需求与终态任务保留、更新迭代、写真实事件/通知同事务。任务/需求重开按 B-05 对齐当前归属，二者都永不清该标记，旧快照不回写。
4. **短事务与固定顺序**：共享作用域状态行先于对象：tenant/settings/member → project/member → iteration → 按 id 排序的 requirement → task → time daily/entry → attachment → request/attempt/通知。不是每次都锁全链，仅锁本次不变量依赖行；多项目升序。需求移动锁项目/需求/涉及任务并按固定顺序；纯 DB 事务死锁/锁等待整体回滚后最多重试两次，重验授权和版本；绝不重跑已经发出的模型/七牛请求。
5. **状态和外部执行分开**：通知/审计/幂等完成跟业务同事务；外部调用在事务外。任务用执行标识/到期回收；AI 超期只失败/结算，不能后台续跑。任务至少一次执行、业务幂等，不承诺外部请求恰好一次。

成员撤权、租户停用、归档/恢复和任务分配/上传绑定/AI 最终提交保护相同作用域行，按 §4.4 区分共享/排他锁，避免“提交前查过一次”后被并发绕过。组织启用用 activated_at 是否已赋值恢复 pending/active；组织整体停用不改成员原状态，单独停用/移除会关闭项目有效区间并撤销当前项目资格，恢复不重新打开旧区间。 组织停用/项目归档令作用域全部 temp 附件 deleted；租户/项目成员撤权令该上传人在相应作用域的全部 temp 附件 deleted，与撤权同事务，按附件 id 排序加锁，保留原到期补偿任务。恢复只开放新上传，不重置 deleted。

### 4.2 历史、统计与搜索

- task_status_history 与 iteration_scope_events 保留稳定原对象 ID；范围事件的 iterationId/taskId/requirementId 均不建指向正文的外键，不随正文删除丢失；排序使用任务版本作为同毫秒的次序依据。范围事件按 object_type 区分任务与需求，保留进入/移出时状态；燃尽只消费 task 事件，从本段开始时状态基线加每日变化求期末剩余数，需求完成数/完成率另算。理想线基于本段起点到计划结束；过期起步为 0，不生成未来实际点。
- 当前迭代 actual_started_at 表示本执行段开始；重开清 actual_ended_at。close_seq 在持有迭代锁后递增，旧段开始/结束和逐日曲线在关闭 JSON 中固定；后续更改计划日期不改旧理想线。
- 工时明细按 workDate；累计偏差按整个任务去重；取消任务实际保留但与有效执行任务分列。投入参考分母按区间相交的 project_member_periods 或区间有工时的去重成员，不按入离天数折算；离开身份保留，不依赖会清理的审计重建。 迭代工时统一为 B-06“日期范围内任务累计工时”，按唯一 TimeEntry.id 汇总；关闭 JSON 固定 timeBasis=task_work_date_range、dateRange、statsAsOf、nonExclusive=true 及租户时区。重开段或另一迭代可能包含同日同条记录，历史视图不得相加求投入，不标为本段新增工时；项目总量另按唯一明细查询，不增工时归属表。
- 普通成员仅本人明细及无成员维度的项目/任务聚合；SQL 的 userId/groupBy/导出维度也检查权限，不先把他人明细返回浏览器。周报共享口径对所有发起角色相同，系统算固定数值，模型不能替换。
- MySQL ngram 搜需求/任务/评论，先过滤租户与有权项目及删除状态；单字/未分词场景用转义 LIKE 兜底，参数化 SQL、分页上限、请求预算与稳定排序，不能超时就返回不准确总数。先建索引和压测，未达标再优化查询，不先加搜索引擎/汇总表。

### 4.3 删除、关联与幂等

跨对象写入检查同 tenant/project；关键关系 FK 约束引用存在，不能把 FK 当作用域授权。nullable 关联先在业务事务解除，不用组合 SET NULL 把非空 tenant/project 一起清空；多态文档引用由保存用例校验。

需求删除解除 task.requirement_id、清自己的评论/引用；曾进入关闭快照的需求 has_close_snapshot=true 时拒绝物理删除，使用取消。任务锁后以 has_close_snapshot 或存在工时拒绝物理删除，time_entries.task_id 的 FK 使用 RESTRICT，工时新增/任务删除共用任务锁。其他任务删除保留最小状态/范围事实；计划迭代仅从未开始且无任务、无需求可删；曾排入对象后已移空仍可删，范围事件保留稳定原迭代 ID，不因外键阻断，也不级联清理。需求移动不删除任务，未完成任务同事务跟随、终态任务保留原迭代。周报仅 weekly_reports.ai_request_id（NOT NULL、UNIQUE、FK RESTRICT）关联请求，通过唯一索引反查 reportId；删除报告保留请求及键，success 无报告时返回 resultUnavailable=true，不能同键再调用。历史作者/操作者 ID 不级联删除，成员离开保存必要显示名，标记已离开。

普通短写用 Idempotency-Key 同事务占键、写业务、存成功结果；scope 为不超过 40 字符的固定操作码（如 task.reopen），摘要含方法、含真实资源 ID 的规范路径、规范化 Body 和版本（DELETE 的 version 查询参数也纳入）。同用户/租户/操作/键作用于不同对象或参数返回 409，不能截断 URL；键为 1～64 位可见非空白 ASCII、大小写敏感。重复先授权再回放，无权/已删不返回旧正文。DB 回滚同时回滚占键；不落一个无法恢复的 processing。短写键保留 7 天，过期后只依赖版本与状态保护；AI 请求键随记录保留，不复用。

### 4.4 必须落实的性能边界（SRC-026）

本节是当前方案的实施补充，关联 NFR-005/006/007、REQ-004/013/014/015/017；变更和未执行项见 [性能收口](changes/performance-boundaries.md)。保留固定权限、状态、精确总数与容量，不新增通用锁、缓存、队列或列表框架。

#### 锁模式与原子批量操作

- 普通只读请求实时查资格，不默认开启写事务或锁整条作用域链。普通业务写入在事务内对本次依赖的资格/归档状态行使用 `FOR SHARE` 当前读，撤权/停用/归档修改相同行时获取排他锁；保护持续到提交，不能用事务外旧资格代替。若当前用例本来就修改该行，则直接取排他锁。
- 开始/重开/关闭迭代、需求移动/重开及涉及任务归属的命令，继续直接排他锁 project，再按既定顺序锁相关对象；普通任务状态/内容保存只共享保护 project 并排他锁实际对象，关闭则通过 project 排他锁与其互斥。工时写入同样共享保护资格/project，锁涉及 task 和 daily 行。不得先共享再尝试升级 project 锁；确需修改父级不变量的命令从入口就选排他锁。
- 成员撤权及安全负责人清空等批量命令，先确定受影响项目并按顺序取得所需排他锁，再处理对象。授权行的具体集合、锁模式与 SQL 写在对应纵向用例中，不新增全局锁矩阵。若负责人清空影响对象版本/历史，仍遵守原事务规则。
- 迭代关闭、需求移动、撤权使用集合查询和批量更新；批次只是同一事务内限制 SQL 参数和内存，不能分批提交。快照只存规定的清单/状态/数值/曲线，不复制正文；工时与历史在 SQL 聚合，禁止每个任务单独查库。快照统计的读视图在取得保护锁后建立，不混用早于锁的可重复读快照。
- Prisma 6 的事务 `maxWait`/`timeout` 按用例显式设置；初始验证采用 maxWait=200ms、普通写 timeout=5s、批量原子命令 timeout=10s。它们是待实测的工程起点，不是已达成承诺；不得无限加超时掩盖逐条 SQL，或为通过测试降低容量、截断快照、取消原子性。超时全部回滚，写结果未知仍按原幂等键查询/重试。
- 2026-10-29 容量校准：仅全量关闭命令采用30s事务上限（4万任务、约6MB不可变快照及集合结转）；关闭预览/完整快照读取10s、燃尽窗口主SQL3s，普通数据API仍重SQL2s/事务5s。保留重操作副本/租户名额与超时回滚，清除快照插入后的整行回读，曲线读取只投影曲线；实际状态码/耗时和未达NFR项见[BE-24证据](changes/backend-capacity-baseline.md)。这不是所有批量命令或全局超时调整，也不是延迟验收通过。

#### 查询、精确计数与索引

- 首版任务默认按 `updated_at DESC,id DESC`，游标包含二者；状态等筛选使用白名单。现有 `idx_tasks_project_updated` 利用 InnoDB 二级索引所含主键；状态筛选加此排序的候选索引为 `(tenant_id,project_id,status,updated_at,id)`，是否保留由真实执行计划决定，不预建所有组合。
- 列表返回摘要，不含 Markdown 正文、评论和完整历史；详情按需获取。结果与精确 total 使用同一授权/过滤谓词和同一次请求的短一致性读视图，count 不受 cursor 的剩余范围限制；先取得合法范围，再查询，不能先全表取回再在 Node 过滤。
- 搜索分别验证 FULLTEXT、高频词、单字 LIKE、无结果与大量匹配。`LIKE` 参数转义，不能把分页 limit 当扫描上限；精确 total 不可用近似值/截断结果替代。查询超时必须失败并保留输入，不能返回部分成功或假 0。搜索输入防抖 300ms，取消过期请求。
- 搜索/任务/工时报表按实际 SQL 执行 `EXPLAIN ANALYZE`，分别记录结果、count、聚合的耗时与扫描行数。累计任务工时与区间投入分别聚合；SQL 去重按明细 id，不靠 Node 加载全部明细。数据库语句预算须能终止底层查询，单独 HTTP 超时或取消等待不能算数据库已停止执行。

#### 最小资源保护

下表是首次混合负载验证的候选值，随真实资源测定后记录部署配置；当前未写入运行配置，也未安装业务依赖。计数在现有应用中按副本/租户限制，满额立即 429（RATE_LIMITED，含 Retry-After），不建立等待队列；DB 不可用/池耗尽使用 503 DEPENDENCY_UNAVAILABLE。获取名额后才做重查询/文件检测或发供应商请求，重复 AI 键先回查，不重复占执行名额；超时/失败/取消在 finally 释放，实际仍运行的后台工作不能提前释放名额。

| 资源 | 每副本总上限 | 同租户每副本上限 | 约束 |
| --- | --- | --- | --- |
| AI 在途操作 | 2 | 1 | 保持已有最多125秒总预算，不持有DB连接等待模型 |
| 上传与检测 | 2 | 1 | 保持20MiB，含临时文件空间/检测时间限制 |
| 附件读取 | 4 | 2 | 背压、空闲超时、取消断开上游，仍逐请求验权 |
| 搜索/报表/导出重操作合计 | 2 | 1 | 首版查询预算以NFR延迟留出认证/序列化余量；导出分批取数，不长期占连接等待客户端 |
| jobs 执行 | 1 | — | 每次扫描最多50条，实际领取不超过空闲执行槽（首版每副本1条），避免排队耗尽租约；到期状态仍由MySQL协调 |
| DB连接 | 10 | — | 所有Client/池合计，不为每个模块新建池；为普通API保留余量 |

2–5副本下以上进程限额的部署总上界为副本数乘单副本限额，租户上界也如此；不宣称全局精确配额或新增分布式信号量。MySQL连接额度另加迁移/运维至少10个余量；压测前核对实例可承载该总额。重操作并发限额不能覆盖普通读写的预算；禁止以扩大DB池掩盖锁等待。

文件代理明确 Nginx 请求/响应缓冲与临时盘限额，不把后端流式视为端到端零缓冲。图片校验增加像素/尺寸及检测开销预算，正文的引用数/字节预算由对应 DTO 明确；不改变20MiB文件规则。所有数值在首个文件用例中验证，不引入图片处理服务。

#### 虚拟列表与混合负载验收

- 正式任务表格和看板各列必须虚拟化，采用 TanStack Virtual 3 的 React 适配，复用 shadcn 表格/卡片；不是所有小菜单/设置列表都套虚拟列表。服务端继续游标分页，看板各列以 status 独立游标/count；虚拟化只控制DOM，不授权一次拉取20万条。
- 稳定业务 id 作 key；只渲染可见区和两侧各5项 overscan，焦点/拖拽中的项目可有限保留。变高内容测量，切筛选重置游标/滚动，打开关闭详情保留原位置；撤权/切组织取消请求并清受限缓存。键盘可到达未挂载的下一项，先滚动挂载再聚焦；拖拽保持活动项和落点可用，错误回滚仍按B-10。
- 查询缓存设置有限页数，回读已淘汰页重新取数；首个列表用例明确页保留数与恢复行为，禁止无限累积。测试已加载1000/10000项时DOM数量随视口/overscan有界，另测逐页追加、尾部、空态、变高、快速筛选、详情返回、键盘和拖拽，不用10条原型证明通过。
- 后端最小负载覆盖：普通任务读写基线；高频词/单字与精确count；千/万任务批量关闭及持续写入；搜索/报表/AI/文件并行时普通API及另一租户。先测试2副本、20/50并发HTTP客户端、混合读写，再验证5副本的连接/限额；这些是测量起点，不替代部署方确定峰值。后台工作也须同时计入。
- 固定种子记录单租户20万任务/100万工时及历史/评论/快照规模，再测50租户偏斜分布（1热点+49小租户），冷/热各运行预热2分钟、采样10分钟。记录p95/p99、吞吐、错误/429/超时率、DB池等待、锁等待/死锁、扫描行数、Node事件循环延迟/RSS和带宽；429不算成功，不用拒绝大量请求制造低p95。按NFR-005核对p95，未达到或未覆盖的负载明确记为未通过/未验证，不推导50租户同时满容量达标。

官方依据：[MySQL 8.4锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)、[Prisma 6事务选项](https://www.prisma.io/docs/orm/v6/prisma-client/queries/transactions)、[TanStack Virtual 3](https://tanstack.com/virtual/latest/docs/introduction)。官方API与上述工程预算分别核对，预算不是厂商推荐值。

## 5. 三条关键业务链

### 5.1 AI 生成、确认与结果回查

```mermaid
sequenceDiagram
  participant W as 浏览器
  participant S as AI Service
  participant D as MySQL
  participant M as 模型
  W->>S: 生成 + 稳定请求键/源版本/区间
  S->>D: 验权/开关/预算，原子登记 request + attempt
  S->>M: 事务外调用（关闭 SDK 自动重试）
  M-->>S: 内容/usage 或失败
  S->>D: attempt 幂等结算；重验作用域与未过期状态
  S->>D: 周报：报告/请求成功/通知同事务
  S-->>W: 临时草稿或周报请求结果
  W->>S: 网络结果未知时按原键回查周报
  S->>D: 过期请求转明确失败，不重调模型
```

- 原始参数白名单仅 project/source/version/区间/选中风险标识；连接测试的 Key 不进 request_params_json/日志，使用不可逆请求摘要比较同键。模型输入另有 input_hash；不会因回查时源数据变化重调。三业务绑定项目，connection_test 为空项目且只允许组织管理员，不是第四项业务能力。
- 默认模板随构建只读发布；租户仅存可空 prompt_template，isCustom 由其是否非空派生；非空覆盖须通过非空正文校验。点击恢复只改前端草稿，带 version 保存成功才清覆盖。系统权限/输入白名单/输出结构不可编辑；虚拟预览不读业务、不调模型、不计量。配置参数修改不重写在途请求；开始时冻结本次内存配置，密钥不落调用正文。
- 每次真实发送前写 processing attempt，固定 usage_month/timezone、输入估算与输出预算；SDK maxRetries=0，业务仅临时故障最多重试一次。T≤60 秒；总预算 2×T+5 秒≤125 秒，固定 deadline，不因重发延长；认证/参数/结构错误直接失败。不因上游 401 退出用户登录。
- token 结算通过 attempt 的未结算条件更新与 monthly 汇总同事务。进程中断按已存预算保守估算，标估算；晚到 usage 不二次累计。调用次数按 request 发起月份一次，attempt/token 按各次发送月份；租户时区后来修改不重分历史。组织总额度汇总全 feature 含测试；在途可超额，无额度预留/硬计费上限。
- 开关/提供商/工时外发关闭、组织停用、项目归档或撤权时，主动将相关在途请求标 invalid；对尚未确认的拆解成功请求也失效，再开启不复活。历史成功周报保留只读，不能用其成功证明当前权限。最终提交与上述失效操作用相同作用域锁/请求条件，先失效则不能成功。
- 拆解返回只在页面内存，模型初次 2–8 条；确认输入为 requestId/sourceVersion + 编辑后选中 1–8 条，全部校验后事务建任务、写 confirmed_at 与幂等结果；0 条拒绝。一个 request 最多确认一次，同键可回放，不同键再次确认拒绝。没有持久草稿；离页告知不保留，返回不自动调用。确认不重新请求模型，源变化/取消/删除拒绝。
- 周报同步 HTTP 等待受总预算约束；刷新或连接断开仍允许同进程在 deadline 前完成，不依赖原连接持有状态。重复请求返回 202 processing，不启动第二次；终态可回查。超期查阅/定时回收条件转 failed，手动新键再生成；迟到响应不得复活。无任何可报告事实时返回 empty，不调用模型、不伪造成功历史。
- 输入先按 allowlist 聚合再检查上下文预算；所选模型上下文未知时初始化维护服务端兼容配置并验证，不开放任意业务参数 JSON；超限明确拒绝且不截断。不发送评论、附件、图片链接、个人工时明细/备注或任何凭据；共享报告中工时数值可由系统展示，外发关闭时不交给模型。

### 5.2 文件上传、引用、读取与清理

1. 浏览器经有权项目上传一个文件；服务端 multipart 流式限实际 20×1024×1024 字节，先做有界检测。需要完整容器校验时可使用专用短期临时目录，校验后流式上传，finally/启动清理应用自己的过期临时文件；不是本地附件存储，不使用共享卷，不把 20MB 文件整批常驻内存。
2. 验证通过后先持久化不可读 temp 上传意图（storageKey）及到期补偿任务，再事务外上传七牛；成功后锁作用域/附件，重验当前权限且仅在 status=temp、upload_completed_at 为空时条件标完成。归档/停用/撤权已将意图 deleted 的，即使后来恢复也返回 409 UPLOAD_INVALIDATED，不复活、不绑定。保留正文、提示重新上传；云成功但 DB 不可用仍由原意图/任务补偿。类型/大小拒绝在意图创建前完成。
3. 文档保存解析稳定附件引用；同项目、四种内嵌图片、上传已完成，按附件 id 排序加锁，同事务同步 reference_type=mount/inline、激活与正文版本。普通挂载解绑不误删其他引用；正文仍引用的图片不能直接删；无引用才逻辑删除并排清理。超期临时清理与绑定争同一行锁。
4. 每次读取先验当前账号/组织/项目/来源文档/文件状态；temp 仅上传人草稿可读，active 须存在有效绑定。后端签七牛内部授权并代理流，绝不 302/返回签名 URL；Cache-Control: private, no-store，普通附件强制下载，禁止 MIME 嗅探，不提前做 PDF/Office 预览。
5. SPA 图片用带 Authorization 的请求层取 Blob，定制 Markdown 图片组件创建 objectURL，离页/撤权取消请求并释放；不能把只在内存的 access token 放 URL，也不能假设 img 标签会携带 Authorization。下载同样走认证取流；限制并发、避免旧组织 Blob 留在新页面。
6. 逻辑删除立即拒绝新读，任务事务外幂等删除七牛对象（已不存在算成功），再记录物理清理时刻；失败退避重试/保留脱敏错误。中断或已输出部分字节不从头拼接重试；用户重试需重新鉴权。已下载副本不能撤回。 对 upload_completed_at 为空的失效意图，保留原到期清理任务，不因一次提前探测到不存在就标最终 cleaned；迟到上传成功仍触发同 Key 删除/重开幂等删除任务，不能以旧清理成功为由跳过。云上传设有界超时，进程中断靠原到期补偿，条件更新不能复活意图；无需新的上传状态表。

二进制、Office 容器和文本校验约束（原 backend-tooling §8，原地保留）：`file-type` 只作二进制签名识别，不证明文件完整或安全。图片/PDF 做签名与格式一致性检查；DOCX/XLSX/PPTX 检查对应 Office 容器标识并限制扫描开销，不把任意 ZIP 放行；DOC/XLS/PPT 按旧版容器及类型区分处理。TXT/MD/CSV 单独验证文本编码和内容是否为文本，结合扩展名白名单及已识别的危险二进制拒绝规则；不能仅信 MIME，也不能把库返回 undefined 当作合法文本证明，文本文件不要求存在二进制魔数。全部文件限制实际字节数、并发与检测时间；有限缓冲/流式检测不丢失上传前缀，异常与取消均清理。AK/SK/Bucket/HTTPS 私有域名由部署方提供，缺配置时仅文件不可用。官方核对：[file-type 能力边界](https://github.com/sindresorhus/file-type#readme)为文档与实现要求核对，不代表已通过真实服务验证。

### 5.3 定时提醒与补偿

- @nestjs/schedule 只周期扫描；每个副本可触发，通过 SKIP LOCKED 短事务领取 due job、写 run_token/lease_expires_at/attempts 并提交，然后事务外执行。完成必须匹配当前 token、running 且未过期；过期回收更换 token，次数用尽保留 failed，运维按已有脚本/日志排查，不新增任务中心。
- 提醒默认每分钟检查；dueDate=D 的到期时刻为租户时区 D+1 日 00:00，再转 UTC 比较：仅 0 < dueAt-now ≤ 24h 触发，now≥dueAt 为逾期不补发，与 dueDate<租户今天一致。按当地下一日零点构造，不把“当前时刻加24小时”当日历换算；时区变更不移动 dueDate，未来检查按新时区，旧通知去重键仍 tenant/task/负责人/截止日期，不重复发送。资格/归档/终态实时重验，创建通知与任务结果同事务。
- jobs 保留当前状态、次数与最后错误，执行过程写 jobId/runToken/attemptNo 脱敏结构化日志，不建独立执行历史表。成功任务默认 7 天后清理，未解决 failed 不自动丢弃，日志按部署策略有限保留。
- 清理类与模型超期扫描复用固定类型处理器，单批有限数量/耗时。云删除可能至少一次，按 Key 幂等；run_token 只能防旧执行者落 DB，不能使外部副作用天然恰好一次。

## 6. 部署、配置与运维边界

| 配置组 | 名称 / 来源 | 启动与边界 |
| --- | --- | --- |
| 基础 | NODE_ENV、PORT、APP_ORIGIN、LOG_LEVEL | 部署方；只信任 Nginx 代理跳数/来源，不接受任意 X-Forwarded-For |
| 数据 | DATABASE_URL、数据库迁移用户凭据 | 同一 MySQL 主库；运行用户最小 DML 权限，迁移用户单独执行 |
| 认证 | JWT_ACCESS_SECRET、CSRF_SECRET、初始 PLATFORM_ADMIN_EMAIL/PASSWORD | 部署秘密；初始化命令一次性建管理员，不每次启动重置密码；恢复命令走服务器权限并审计 |
| AI 主密钥 | AI_ENCRYPTION_KEY、AI_ENCRYPTION_KEY_VERSION | AES-256-GCM，所有副本一致，随密钥版本留旧解密能力；不提交真实值；提供商 Key 存数据库密文 |
| 七牛 | QINIU_ACCESS_KEY、QINIU_SECRET_KEY、QINIU_BUCKET、QINIU_REGION、QINIU_PRIVATE_DOMAIN | 服务端共享；缺配置文本可启动，启用时验证完整性，资源由部署方开通 |
| 容量 | DB_POOL_SIZE、AI_MAX_CONCURRENT、UPLOAD_MAX_CONCURRENT、临时目录/空间配额 | 每副本受限，DB 总连接=副本数×池大小+迁移/运维余量；默认值随初始基准设定并记录，不承诺无界并发 |
| 模型出网 | AI 提供商 Base URL | 组织管理员配置目标地址；生产只接受 HTTPS，开发/测试可使用 HTTP 内网模型；校验 URL，不跟随重定向，不执行代理脚本 |
| 模型预算 | AI 能力 contextTokens / maxOutputTokens | 各能力按所选模型独立维护总上下文与最大输出；缺上下文时提示补配置，调用前保守估算输入并预留输出，超限不调用/不新增用量 |

Nginx 托管 SPA history fallback；`/api` 保留真实 404 不回 index.html；仅代理到 server 私网，MySQL 不暴露公网。统一 HTTPS，multipart 请求上限至少 21m 并验证总开销；AI 路由读取 135 秒、前端 140 秒配合服务端 125 秒上限，普通 API 不放宽。安全 CSP 配合 blob: 图片，不允许任意 HTML/JSX 执行；外链图片不自动加载。

Compose 交付 MySQL、至少两个 server、Nginx；同一 server 镜像内置相同模板/迁移版本，配置一致。迁移是部署单次任务，不让每副本启动抢迁移；健康 live 只进程，ready 验 MySQL 可读写所需连通，七牛/模型连通另作诊断，不把可选外部故障判进程死亡。SIGTERM 停接新流量、停止领取新 job，并在固定预算内等待当前 job 和在途请求收口；超时记录稳定告警后退出，租约到期再由其他副本回收，不承诺重启续跑。

### 外部地址的最小保护

管理员配置模型地址也不等于可任意探测主机。生产仅允许 HTTPS，开发/测试可显式允许 HTTP；禁止 URL 内嵌用户名密码，匹配部署允许 origin，阻止云元数据/link-local，DNS 解析和重定向后都重验，默认不跨 origin 跳转。合法内网模型仍需由部署明确加入允许集合，并在生产提供 TLS。测试只作最小模型请求，返回规范化错误，日志不记录 Key/完整 URL 查询参数/正文；这属于现有 Base URL 功能边界，不新增代理产品。

### 迁移与恢复

当前无生产数据库，不声称执行迁移。首次生成 Prisma schema 和 SQL 后，空 MySQL 8.4 库完整 migrate、重新生成 Client，并测试 FK/原生 FULLTEXT/项目锁单 active 约束；已应用迁移只追加。发布优先可兼容的扩展迁移，应用回滚前检查 schema 兼容；破坏性变更依赖备份/恢复演练，不用 migrate reset 回滚生产。

演示 seed 单独命令、幂等、固定测试租户；不覆盖真实组织、权限、密码，不依赖七牛/模型。数据库备份与七牛对象备份分开，清单对应 storageKey；主密钥独立恢复。演练记录对象数量、资源、RPO≤24h/RTO≤4h 的实际达成情况，不用空库演练代替真实量级证明。

## 7. 关键决策（精简 ADR）

| ADR | 背景/需求 | 决定与替代 | 代价 / 决定依据 |
| --- | --- | --- | --- |
| ADR-001 | REQ-010/011，多租户/多副本 | NestJS 模块化单体 + MySQL；不拆微服务/Redis | DB 承担协调与单主风险；既有技术选型授权 |
| ADR-002 | REQ-001/002，实时撤权 | access + 轮换 refresh + DB 当前资格/版本；不信旧 JWT 角色 | 每请求查询但立即撤权；B-01/09 |
| ADR-003 | REQ-004/014/017，状态/并发 | 乐观版本 + 项目行锁/当前读 + 不可变关闭快照/单向删除保护标记 | 必须明确事务与锁顺序；裁剪额外守卫表，不增加通用状态机 |
| ADR-004 | REQ-005/006/009，AI 等待/隐私 | 同步受限调用、独立 attempt、请求回查、无自动续跑 | 进程中断需手动重新生成；B-07/10 与工具评估 |
| ADR-005 | REQ-015，文件立即撤权 | 七牛私有 + 应用鉴权代理，稳定内部引用 | 应用承担带宽/临时缓冲；不选浏览器直传/公开 CDN；用户指定七牛 |
| ADR-006 | 全部页面/API，简单 SDD | Zod/Controller→OpenAPI→生成前端类型；最小模块/纵向切片 | 初始化需验证 Zod/Swagger/Fastify 兼容；不维护另一套手写类型系统 |

ADR 为现有产品规则的工程选择；未经用户逐项审阅的新文案不记成历史“已批准”，本轮授权是补齐方案。

## 8. 需求覆盖、验证与进入开发的条件

| 需求 | 负责模块/契约 | 必验内容 |
| --- | --- | --- |
| REQ-001 | identity/workspace，API §2/3 | 无组织登录、邀请/恢复/轮换、旧会话撤销 |
| REQ-002 | workspace，API §4 | 显式成员、归档安全例外、负责人交接 |
| REQ-003 | work-items，API §5 | 人工状态/取消重开、需求排期与移动跟随、删除解关联、旧内容冲突 |
| REQ-004 | work-items，API §5 | 阻塞/终态路径、四列看板、有需求任务迭代一致、闭迭代重开 |
| REQ-005 | ai/work-items，API §7 | 2–8 草稿/1–8 确认、源版本、幂等 |
| REQ-006 | ai/reports，API §7 | 权威数值/共享口径、断线回查、历史不回写 |
| REQ-007 | insights/ai，API §7 | 规则独立、取消排除、仅手工采纳 |
| REQ-008 | insights，API §8 | 分母/区间与累计分离、普通成员无个人维度 |
| REQ-009 | ai/workspace，API §7/9 | 三能力/默认模板/候选测试/软配额/密文 |
| REQ-010 | 部署与 infrastructure，API §10 | 双副本、幂等 seed、探针、对象独立恢复 |
| REQ-011 | workspace，API §3 | 待领取/停用恢复、平台隔离、跨租户拒绝 |
| REQ-012 | work-items/notifications，API §5/8 | 新增 @、偏好优先、真实事件同事务 |
| REQ-013 | insights，API §8 | 有权搜索/准确总数、四组及全部任务入口 |
| REQ-014 | work-items，API §6 | 单 active、需求与任务范围/状态历史、需求结转、快照与执行段 |
| REQ-015 | attachments，API §5/10 | 20MB/类型、引用竞争、失权/签名过期/补偿 |
| REQ-016 | audit/导出，API §8/10 | 平台/租户日志分界、导出维度与公式注入 |
| REQ-017 | timesheets，API §6 | 日上限/改日期、历史成员、窗口/聚合越权 |

验证分层：纯规则单元（状态/步长/统计/模板）→真实 MySQL 集成（FK/版本/事务/日上限/单 active 当前读/领取回收）→Fastify HTTP（复用 setupApp、init/ready/close）→前端交互/Playwright → 双副本 Compose + 七牛/模型桩故障 → 实际七牛/模型联调及固定数据负载。Mock 不能证明数据库或云验收；工程命令以实际 package scripts 与 [开发约定](development.md#3-验证要求与命令) 为准；框架范围已运行的检查见 [版本同步记录](changes/runtime-baseline.md)，上述业务、数据库和云服务验收尚未执行。

并发以现有五条核心场景优先，再覆盖撤权与提交、AI 超期/迟到、首次日合计与跨日修改、刷新与恢复竞争这些具体不变量；不是每张表造测试，也不把“只测五条”当验收上限。NFR-005 记录硬件/池/并发/分布/保留量/冷热状态，不能宣称单租户达标就代表 50 租户满载。

工程初始化顺序：核实 Git 布局 → 锁定选定主版本可兼容的依赖和 Node/pnpm → 最小入口/质量脚本 → Prisma/原生 SQL 与真实测试库 → Zod/Swagger/Fastify 小验证 → 实际 OpenAPI/客户端生成 → 登录/项目/任务一个纵向用例。Plan 再把本表细化至 AC 和可执行任务；本轮不创建虚假的已运行验证命令或空成功测试。

### 需求与迭代归属

需求当前迭代作为需求表的可空字段，进入实现中前必须非空，实现中可因迭代关闭暂时为空；目标迭代须同项目且 planned/active。任务重开有需求时取需求当前迭代（可空），需求仍属已完成迭代则409 STATE_CONFLICT且任务状态/归属不变；无需求时才按原迭代是否关闭决定清空或保留。需求重开同事务对齐其全部未完成任务的迭代，终态任务和所有任务状态不变；单独重开迭代仍不拉回任务。以上重开复用 project→iteration→requirement→task 锁顺序并重验当前读，归属实际变化写范围事件/审计及对象 version+1，不修改旧快照。需求移动是独立命令，仅未完成需求可移动，锁项目/需求/涉及任务后同事务更新需求、未完成任务和 `iteration_scope_events`；done/cancelled 任务保留原迭代。有需求的任务执行态迭代不单独编辑，创建时从需求派生并以 `TASK_ITERATION_MISMATCH`/`REQUIREMENT_NOT_PLANNED` 拒绝不一致请求；需求当前迭代已完成时拒绝新建任务，须先重开需求。已完成/已取消需求下因关闭迭代移出的未完成任务保留需求关联但无迭代，是执行态迭代一致性的唯一例外；按需求 done/cancelled 且需求迭代非空、执行态任务迭代为空识别，互转执行态/完成前按既有锁序重验，返回409 STATE_CONFLICT且不改任务，须先重开需求对齐归属。取消与内容/评论/附件/真实工时维护仍按各自规则，不额外冻结。迭代关闭先固定需求与任务快照，再移出该迭代内未完成需求及全部执行态任务（含无需求任务）；完成/取消需求与终态任务保留。燃尽仍只消费 task 事件，需求完成数/完成率独立统计。对应 REQ-003/004/014、AC-104/105；真实事务与并发尚未运行验证。

### 本轮收口用例

除已有并发场景，必须验 AC-031/077/100/101/102/103/104/105：双标签同时刷新且组织不同；恢复链接 A/B 替代/消费与改密竞争；旧 pending 邀请与停用/移除/接受竞争；失效上传在恢复后迟到及清理先发生；同日迭代日期累计非独占口径；截止零点/24小时/时区边界；需求移动与任务创建/迭代关闭并发；关闭全部执行态任务（含无需求任务）结转、需求移动后任务重开、先重开迭代再重开需求的归属对齐，以及需求仍属关闭迭代时任务重开的拒绝路径。均是后续实际验收要求，不把文档推演标为通过。

### 快照工时合计精度修正

按用户“那就扩大精度”的授权，迭代关闭快照 estimate_hours / actual_hours 扩为 DECIMAL(12,2)，合计仍精确计算并以十进制字符串返回；单条范围、组织日上限、日期口径和关闭事务不变。对应 REQ-014/017、AC-050/081/101、NFR-005，见 [变更与验收](changes/snapshot-hours-precision.md)。当前仅模型/契约修正，真实 MySQL 写入与关闭原子性仍待实现验证。

## 9. 剩余输入与证据

没有未决产品状态/权限策略；实施所需的真实七牛资源、模型兼容地址/Key、HTTPS 域名、CI/部署凭据与运行资源由部署方提供，不写进仓库，不阻塞本轮文档交付。版本兼容、上传格式检测、数据库竞争与性能是工程初始化/验收的真实风险，不能由技术设计宣布通过。

r3 结构文档的历史核对见 [结构优化验证](evidence/data-model-refinement-validation.json)，变更见 [本轮 SDD](changes/data-model-refinement.md)。 六项产品闭环的续检、验收映射及当时输入摘要见 [产品闭环核对](evidence/product-closure-r11-validation.json) 与 [闭环变更](changes/product-closure-r11.md)；旧报告按其记录的文件摘要解释。原 r1/r2 及既有验证记录保留供追溯，不代表当前已运行验收。历史输入快照只供追溯，不替代当前文件。r4 技术版本同步及当时摘要见 [本轮验证](evidence/runtime-baseline-validation.json)。

官方事实依据：[NestJS Modules](https://docs.nestjs.com/modules)、[Prisma 6 MySQL 映射](https://docs.prisma.io/docs/orm/v6/overview/databases/mysql#native-type-mappings)、[MySQL 8.4 锁定读](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)、[OpenAI Node SDK v5 重试/超时](https://github.com/openai/openai-node/blob/v5.0.0/README.md#retries)。用户后续要求使用最新 Nest CLI，框架已更新为 NestJS 12/配套 Fastify 5；原生 Zod/Swagger 和检查见 [初始化记录](changes/framework-bootstrap.md)。业务架构和数据库方案尚待实现验证。

## 10. v1.1编码助手接入（只读切片实施）

保持v1架构；SRC-024原[V11-16方案](changes/developer-assistant-v1.1.md)已按SRC-028进入首个只读切片，实际实现见本节末。后续统一开发Skill与写入能力仍待实施，复用业务Service/授权/事务/版本/幂等；不新增微服务、向量库、消息队列或编码运行平台。只读项目上下文与本人写入分开授权，终态不连带更新需求/迭代；确认由客户端/Skill承担，服务端仍按当前资格与版本决定是否提交。接入不属于现有三项AI业务能力，也不使用其提供商或配额。现有ADR对v1仍有效，不把未来接入作为已完成的ADR实现。


## 需求资料与分析架构增量

采用现有 NestJS/Prisma/七牛/AI 管理，新增需求内资料与个人对话；HTML 必须走独立来源的凭证入口，不能同源 inline。资源预算、锁顺序、受限完整回复式调用和恢复按 [技术方案](changes/requirement-resources-ai-analysis.md) §3/5/8/9 实施。

## AI 综合拆解增量（2026-10-30）

拆解新增授权资料读取和parse5静态HTML语义提取，资料读取在事务外；只保存选择与摘要快照元数据。确认事务先保护项目写入，重验任务集合/所选资料并原子创建；不把模型或云读取放入事务。见 [变更](changes/requirement-breakdown-context.md)。

2026-10-30 首个切片在既有Nest/Fastify内接入官方SDK 2.x无会话Streamable HTTP（JSON响应），组织令牌与浏览器JWT分离认证，复用AccessService及现有需求/任务/资料读取服务。仅五个只读工具开放；实际范围见[开发记录](changes/developer-assistant-implementation.md)，不表示后续任务回写或三宿主验收完成。

2026-10-30 回写切片复用WorkItemCommandsService的任务锁与事务内状态方法、CommentsService的事务内创建方法；开发助手用例统一授权、限定当前负责人、校验任务/需求/PRD版本并包裹幂等。状态/评论/通知/审计一起提交，事务不下载文件、不执行客户端检查命令。回写响应以事务提交为准，不在提交后将成功改报为新授权失败；读取响应仍执行返回前再验权。见[回写记录](changes/developer-assistant-writeback.md)。

V11-16统一Skill采用单个静态文件随Web public资源发布，三个客户端安装同一正文；无新增执行服务、AI供应商调用或独立状态存储。关联任务分页复用既有任务查询/绑定游标。原生宿主测试仅使用专用测试库和临时配置，不修改用户设置；详见[收尾记录](changes/developer-assistant-completion.md)。

## TC 架构增量（设计未实施，2026-10-31）

r2沿既有Nest/Prisma/MySQL及React/shadcn栈增加testing业务模块；AI生成复用请求/配额/SSE/人工确认，MCP为同服务薄适配。本地宿主执行，平台无shell/远程浏览器执行器。human/ai使用相同批次/条目模型并由服务端按入口隔离结果；不明确独立建表，人类澄清后按clarityRevision要求分别重测，不自动改业务完成状态。

表格和只读思维导图共用数据/版本/筛选，原生DOM/SVG有界渲染，目标新增运行时npm依赖仍为0，不新增图布局库/队列/向量库/权限引擎。事务/来源版本/CAS租约及切片见[实施设计](changes/requirement-testing.md#7-技术实施设计)，容量和宿主实际支持仍需验收。
