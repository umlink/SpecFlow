# 需求 PRD、交互稿与 AI 分析技术方案

- 修订：r1，2026-10-30。
- 来源：用户提出多份 Markdown PRD、单文件 HTML 交互稿和需求 AI 对话，并要求“先出一个技术方案”。
- 当前状态（2026-10-30）：RR-A～D 主体及本地验证已实现，RR-E 为部分完成；真实新增资料云链路、独立 HTTPS 预览部署与多副本仍待验收。代码已随 `103e5aa`、`bd0c90e` 提交并推送；未执行部署。
- 当前交付边界：第 14～15 节保留当轮历史；综合拆解已由后续增量覆盖，当前有效输入见 [综合拆解](requirement-breakdown-context.md)，当前剩余项见 [交付状态](delivery-status-sync.md)。
- 关联：REQ-003（需求）、REQ-005（需求拆解）、REQ-009（AI 设置与用量）、REQ-015（附件），以及 B-01/B-07/B-08/B-09/B-10。

## 1. 目标与边界

需求保留现有标题、Markdown 简要说明、属性、状态、关联任务、评论和普通附件，增加三项能力：

1. PRD：上传多份 `.md`，以目录树组织，选择后在右侧阅读，支持文内标题定位。
2. 交互稿：上传多份自包含 `.html`，在隔离的 iframe 中体验交互。
3. AI 分析：在当前需求内多轮提问，可选一份或多份 PRD，也可基于全部当前 PRD 分析需求。

推荐首版支持文件夹、文件重命名/移动/排序、替换/删除/下载、个人会话保存与完整回复式对话。替换生成修订标识，但不提供历史版本还原或版本比较。

首版不包含在线文档编辑、协同编辑、ZIP/多文件站点、HTML 真实接口联调、HTML 视觉理解、组织知识库、向量数据库、自动改写需求或自动创建任务。流式输出和现有 AI 拆解读取 PRD 分别列为后续增量，不暗中改变现有三个 AI 能力。

### 1.1 与当前规则的差异

| 当前规则/实现 | 本方案建议 | 实施时必须同步 |
| --- | --- | --- |
| [spec B-08](../spec.md#b-08-七牛云与稳定文件引用) 明确拒绝 HTML，普通非图片附件强制下载 | 仅需求交互稿专用上传入口接受 HTML；仅隔离预览入口允许执行 | REQ-015、B-08、类型校验、内容响应、应用及预览来源策略 |
| B-07、AC-085 排除附件输入；提示词系统约束禁止读取附件 | 新增能力仅可读取当前需求授权 PRD 的文本 | REQ-009、B-07、对应验收、AI 外发清单及新能力系统约束；原三能力保持原白名单 |
| 当前需求只有 descriptionMd 和普通附件引用 | 增加有类型、目录和修订标识的需求资料 | REQ-003、数据模型、API、设计规范 |
| AI 仅 breakdown/weekly_report/risk_advice；调用适配器非流式 | 增加 requirement_analysis，多轮消息由业务层组装，首版仍非流式 | 能力 schema、设置页、默认模板、额度与请求生命周期 |

相关 AC-006/066/075/085/087/088/091/093/094/097 继续约束原能力。本文使用独立的 RR-* 验收编号，不在方案阶段修改当前 REQ/AC 总数或表数量。

## 2. 现有实现与复用点

| 位置 | 已确认能力 | 本次处理 |
| --- | --- | --- |
| [需求详情](../../web/src/features/requirements/requirement-detail-page.tsx) | Markdown 说明、属性、评论、普通附件、AI 拆解 | 组合新页签与 AI 面板，原操作继续使用原接口 |
| [Markdown 渲染](../../web/src/components/business/markdown-render.tsx) | 统一安全渲染、现有 Markdown 插件与内嵌媒体 | PRD 和 AI 回答复用；不让 PRD 执行原始 HTML |
| [附件模块](../../server/src/modules/attachments/attachments.service.ts) | 临时上传、正式引用、应用鉴权读取、七牛存取与补偿 | 增加用途限制与需求资料所属对象解析，不另写上传/清理引擎 |
| [文件校验](../../server/src/modules/attachments/file-validation.ts) | MD 白名单、UTF-8 文本校验、大小与内容检查；没有 HTML 白名单 | 普通附件规则不变，为交互稿建立独立校验分支 |
| [附件内容入口](../../server/src/modules/attachments/attachments.controller.ts) | 鉴权流读取、no-store、nosniff，非图片附件下载 | 继续用于下载；不能直接改为同源 HTML inline |
| [AI 调用管理](../../server/src/modules/ai/ai.service.ts) | 开关、预算、权限、幂等、attempt、用量与失效 | 新能力复用；对话历史和回答内容存入业务表 |
| [模型适配器](../../server/src/infrastructure/ai/ai-provider.ts) | OpenAI 兼容调用，system/user 输入，stream:false | 首版把合法多轮历史作为结构化数据传入，不改旧能力协议 |
| [现有模型](../../server/prisma/schema.prisma) | Attachments、AttachmentReferences、AiRequests 等 | 复用存储和计量实体，不把 AiRequests 当聊天记录表 |

本表是源码核对，不代表新增能力或真实七牛/模型联调已通过。

## 3. 总体结构

```mermaid
flowchart LR
  UI[需求详情：概览 / PRD / 交互稿 / AI 面板]
  RES[需求资料模块]
  ATT[现有附件模块]
  CHAT[需求 AI 分析模块]
  AI[现有 AI 调用管理]
  DB[(MySQL)]
  KODO[(七牛私有空间)]
  PREVIEW[隔离预览来源：专用入口]
  MODEL[已配置模型]
  UI --> RES
  RES --> ATT
  RES --> DB
  ATT --> KODO
  UI --> CHAT
  CHAT --> RES
  CHAT --> DB
  CHAT --> AI
  AI --> MODEL
  UI -->|创建预览凭证| RES
  UI -->|表单 POST，目标为 iframe| PREVIEW
  PREVIEW --> RES
  PREVIEW --> ATT
```

保持一个 NestJS 应用。需求资料在 requirements 域内按用例拆分 Service/Controller；对话编排位于现有 ai 模块，复用需求资料的授权读取方法。HTML 隔离通过独立来源和反向代理入口实现，不增加文件服务器、消息队列或微服务。

## 4. 页面与交互

### 4.1 页面结构

- 顶部保留需求编码、标题、状态、优先级、负责人和原有操作。
- 主内容页签为“概览 / PRD 文档 / 交互稿”。概览保留简要说明、关联任务、评论与普通附件等原有信息。
- PRD 页签为可调整宽度的左侧文件树和右侧阅读区；选中文件后显示标题大纲。文件层级和文内标题不是同一数据结构。
- 交互稿页签为左侧文件树和右侧预览区，提供刷新与全屏容器；全屏不脱离受控 iframe，也不新增直接打开原始 HTML 的入口。
- “AI 分析”按需展开侧面板，可扩大为主视图；不常驻三列挤压阅读区。可在阅读 PRD 时将当前文件加入参考范围。
- 沿用白底、现有主题 token、shadcn/ui 组件、间距及错误提示。窄屏折叠文件树，预览和聊天分别占满可用区域。

推荐用查询参数保存可分享的选中文件和页签，例如 `?tab=prd&resourceId=<id>`；它们仅定位视图，不参与授权。现有规范默认局部 tab 使用组件状态，此处为资料深链的局部例外，实施时记录到前端变更说明。会话 ID 可保存在当前用户视图参数，但其他人拿到链接不能读该会话。

### 4.2 资料操作

- 多文件选择按文件逐个上传并独立报告成功/失败；首版客户端最多两个并发，不引入批量原子导入。
- 新文件默认放入当前目录；同名不自动覆盖，返回名称冲突，由用户重命名或显式替换。
- 替换必须显式指定目标文件及对象版本。替换成功才切换当前引用，原文件在没有正式引用后进入原清理链路。
- 文件夹仅允许删除空目录。移动校验同需求、同资料类型和无环；不提供递归批量删除。
- 读取失败保留文件树与当前选择，显示重试。删除当前文件后选择同目录下一项或空态。
- 首版 PRD 仅读取上传内容；不提供浏览器直接保存任意修改后的 Markdown。

### 4.3 权限建议

| 操作 | 权限与状态 |
| --- | --- |
| 查看资料、下载、隔离预览 | 当前项目成员；归档后仍可读；未加入项目的 Owner/Admin 无内容权 |
| 上传、新建目录、重命名、移动、排序 | 当前项目成员且项目活动，复用需求内容维护权限 |
| 替换/删除文件 | 当前文件上传者、项目负责人或已加入项目的 Owner/Admin，且项目活动；沿用现有附件删除权限，不能用替换绕过 |
| 删除空目录 | 创建者、项目负责人或已加入项目的 Owner/Admin，且项目活动 |
| 新建分析会话、提问、删除本人会话 | 当前项目成员且项目活动；独立能力可用才允许提问 |
| 查看个人会话 | 本人且当前仍有项目访问权，归档后可读；管理员身份不放开他人私聊 |

需求已完成/已取消不额外禁止阅读资料或只读 AI 分析；项目活动时可按上述权限维护资料。原 AI 拆解的取消需求限制继续保持，分析不会重开需求或新增关联任务。

### 4.4 推荐初始资源预算

以下为待容量验证的实现起点，并非已经达标：

| 项目 | 建议上限 | 处理 |
| --- | --- | --- |
| 当前有效 PRD / HTML | 每需求各 50 份 | 超限拒绝新增，允许替换/删除 |
| 文件夹 | 每需求各类型最多 50 个，目录深度最多 3 层 | 服务端校验；单次返回整棵有界树 |
| 单份 PRD | UTF-8，最多 1 MiB | 小于现有普通附件 20 MiB；上传上限不等于可送入模型的预算 |
| 单份 HTML | UTF-8，最多 5 MiB | 限制内嵌资源与浏览器解析成本，拒绝二进制/压缩内容 |
| 用户问题 / 会话 | 每条最多 8,000 字符，每会话最多 100 次提问 | 达上限引导新建会话；每次仍检查实际上下文预算 |
| 会话列表 / 消息列表 | 默认 20，最多 50，稳定游标 | 不一次加载全部历史 |

保留普通附件既有 20 MiB 白名单规则。目录上限、字节限额、反向代理限制和前端提示必须来自一致配置/契约，不能只限制浏览器。

## 5. 数据模型与一致性

建议新增四张业务表，并扩展现有附件与需求表；迁移以实际 Prisma 设计和审查为准。本轮不生成迁移。

### 5.1 requirement_resources：目录与当前文件

| 字段 | 含义 |
| --- | --- |
| id / tenant_id / project_id / requirement_id | UUID 与完整作用域 |
| category | `prd` / `prototype`，文件夹也属于一种分类 |
| node_type / parent_id | `folder` / `file`；根目录 parent_id 为空 |
| name / normalized_name / sort_order | 展示名、同级重名校验值、同级稳定顺序 |
| attachment_id | 文件当前附件；文件夹为空 |
| content_revision / version | 内容修订标识与元数据乐观锁，均从 1 开始 |
| created_by / updated_by / created_at / updated_at | 操作人与时刻 |

目录树以 parent_id 邻接关系存储；不引入闭包表、物化路径或通用文档中心。索引覆盖 `(tenant_id, project_id, requirement_id, category, parent_id, sort_order, id)` 及 attachment_id。

同级重名按去空白、Unicode 规范化和不区分大小写的规则判断，拒绝路径分隔符/控制字符；所有树修改先锁同一需求行，统一检查名称、数量、父目录和环路，避免 MySQL 根目录 NULL 唯一键漏约束。上线前为查询与并发写入补真实 MySQL 验证。

文件必须引用同作用域、当前操作者上传且用途匹配的 temp 附件。通过 AttachmentReferences 挂载，新增 documentType=`requirement_resource`，referenceType 继续使用 `mount`，不另发明引用状态。扩展附件所属对象解析，使该类型回溯到父需求检查权限。

资料不出现在概览的普通附件列表。专用附件不能通过普通 requirement/task/comment 的 mountIds 或 Markdown 引用绕过用途检查。

### 5.2 现有表扩展

| 表 | 建议字段/变化 | 原因 |
| --- | --- | --- |
| requirements | resource_version，默认 0 | 所有资料树写入递增，用于整树修改、数量与命名一致性 |
| requirements | prd_version，默认 0 | PRD 新增、替换、删除递增，用于“全部 PRD”上下文及回答失效判断；目录移动/重命名不递增 |
| attachments | purpose，默认 `general`；intended_requirement_id，可空 | 专用上传用途为 `requirement_prd` / `requirement_prototype`；上传意图绑定需求，不能跨需求复用 |
| AttachmentReferences 及 DTO | 新所属对象类型的解析/校验 | 沿用 active/temp/deleted、引用保护与清理机制 |

不复用 requirements.version 表示每次文件排序变化，避免影响原需求编辑。资料写事务锁需求并独立比较 resource_version；本文件 API 的 `treeVersion` 映射该字段。PRD 内容变化会改变 prd_version；普通属性/说明更新继续改变原 version。

### 5.3 requirement_ai_conversations：个人会话

字段：id、tenant_id、project_id、requirement_id、owner_id、title、version、next_sequence、in_flight_request_id、created_at、updated_at、deleted_at。

仅会话所有者且仍有项目权限时可读写；项目负责人、组织管理员不自动获得其他人的聊天内容。资料仍是项目成员共享。首版没有共享会话或成员协作聊天。

in_flight_request_id 由 MySQL CAS 占用，保证同会话单次处理中；不能依赖实例内变量。取消、失败、超时恢复及成功提交都按对应 requestId 释放，迟到响应不能释放后续请求的占用。

列表索引覆盖 `(tenant_id, project_id, requirement_id, owner_id, deleted_at, updated_at, id)`；in_flight_request_id 非空值唯一，避免一个请求错误占用两个会话。与需求建立受控外键关系，删除必须先完成业务清理，不能靠数据库级联遗漏附件引用和 AI 失效。

### 5.4 requirement_ai_messages：提问、回答与来源

字段：id、conversation_id、tenant_id、project_id、sequence、role、content_md、ai_request_id、reply_to_id、status、source_manifest_json、context_hash、created_at、completed_at。

- role 为 user/assistant；assistant 初始 pending，终态为 completed/failed/cancelled/invalid。它是消息状态，不直接扩展 AiRequests 的 processing/success/failed/invalid 枚举。
- `(conversation_id, sequence)` 唯一；ai_request_id/reply_to_id 建索引，稳定关联一次提问和回答。
- source_manifest_json 只存来源 ID、文件名、content_revision、attachment_id、sha256、章节锚点及源需求版本，不重复保存全部 PRD 正文。
- 聊天正文是用户明确保存的业务内容，区别于不记录正文的运行日志/AiRequests 参数。回答不写进需求说明，也不自动成为共享评论。
- 首版不保存旧文件版本。文件被替换/删除后，旧回答保留并标记“依据旧资料”，原文入口显示已更新/不可用，不冒充原文仍可复现。
- 删除会话使其立即不可读，并取消/作废其在途回答；随后清理正文。既有 AI 用量与必要调用元数据按原保留规则保留。

历史会话默认保留到用户删除或需求删除，不另设后台自动清空周期；需要租户级保留策略时另行决策。项目撤权立即拒绝整个会话的新读取，不能因 owner_id 仍相同而放行。

### 5.5 requirement_preview_tickets：一次性预览凭证

字段：id、token_hash、tenant_id、project_id、requirement_id、resource_id、content_revision、actor_id、session_id、token_version、expires_at、consumed_at、created_at。token_hash 唯一，expires_at 索引支持到期清理。

使用密码学安全随机 32 字节凭证，仅返回一次明文，数据库只存哈希；有效期建议 60 秒，一次消费。绑定当前 Actor 的 userId/sessionId/tokenVersion、文件及修订，登出或安全版本改变后不可继续消费；不可作为普通 API 或七牛访问凭证。短期记录按原定时任务框架清理，不新增队列。

### 5.6 写入、删除与失效

统一锁序保持既有资格/项目保护顺序，再锁 requirement → resource → conversation（需要时）→ AI request；多对象按 ID 稳定顺序。资格保护复用当前共享/排他锁策略，不把所有租户写入串行化。外部七牛或模型调用不放在事务内。

1. 上传前建立绑定需求和用途的 temp 意图；失败/归档/失权沿既有补偿语义处理。
2. 创建或替换资料在短事务中重验资格、版本、temp 所属和上传完成，建立正式引用，再切换当前文件及递增版本。
3. 替换/删除解绑旧引用；确认无引用后登记逻辑删除及物理清理。不可先删旧对象再等待新上传。
4. 删除需求同事务使全部资料、预览凭证和会话不可访问，失效在途分析，并解绑资料附件；云清理在事务后执行。不得仅删除 requirement_resources 而遗留有效引用。
5. 归档后可读资料/旧聊天，可创建只用于读取的短期预览凭证；禁止上传、树修改、新建/删除聊天和新 AI 提问，遵守现有归档只读规则。
6. 恢复归档、成员重新加入或 AI 重新启用都不复活旧 temp、凭证或失效调用。

## 6. 接口草案

定义 `P=/api/tenants/{tenantId}/projects/{projectId}`，`R=P/requirements/{requirementId}`。常规 JSON 沿用现有成功/失败外壳、数字错误码及 requestId；本文字段是待实现的 DTO 草案，不手改 OpenAPI 或前端生成类型。

### 6.1 资料与预览

| 方法与路径 | 请求 / 返回 | 关键约束 |
| --- | --- | --- |
| GET `R/resources?category=prd\|prototype` | → `{treeVersion,prdVersion,items:[ResourceNode]}` | 返回完整有界树及元数据，不返回所有文件正文 |
| POST `R/resource-uploads?category=...` | multipart file → temp Attachment | 路由决定用途及父需求，不信任客户端 mime/purpose |
| POST `R/resources` | `{category,nodeType,name,parentId,attachmentId?,treeVersion}` → node + 新 treeVersion | 文件绑定 temp；文件夹不带附件；Idempotency-Key |
| PATCH `R/resources/{id}` | `{version,treeVersion,name?,parentId?,sortOrder?}` → node + 新 treeVersion | 显式字段白名单，不能改 category/nodeType；不允许跨树移动 |
| POST `R/resources/{id}/replace` | `{version,treeVersion,attachmentId}` → node + 新 treeVersion | Idempotency-Key；相同类型、同需求的新 temp |
| DELETE `R/resources/{id}?version=...&treeVersion=...` | → 204 | 有权、二次确认；文件夹必须为空；重复已删不制造第二次审计 |
| GET `R/resources/{id}/markdown` | → `{resourceId,contentRevision,sha256,markdown}` | 仅 PRD，字节限额后读取；no-store；客户端生成文内大纲 |
| GET `R/resources/{id}/download` | → 文件流 | 强制 attachment、nosniff、鉴权、no-store |
| POST `R/resources/{id}/preview-tickets` | `{contentRevision}` → `{ticket,expiresAt,renderOrigin}` | 仅当前 HTML；读权限；短期凭证，不能用于任意文件 |
| POST 隔离来源 `/api/requirement-preview/render` | form-urlencoded `{ticket}` → HTML 或通用错误页 | 仅凭证校验入口，独立来源，消费与资格重验；不套 JSON |

ResourceNode 至少含 id/category/nodeType/parentId/name/sortOrder/version/contentRevision，以及文件 mimeType/sizeBytes/updatedAt；响应中不返回 storageKey 或七牛签名地址。

创建/替换的幂等摘要包含 tenant/project/requirement、操作者、完整输入及版本；同键不同输入冲突。网络结果未知时先查树/原幂等结果，不自动重复上传/创建。DELETE 的已删重放在有权前提下可返回 204；不得因此泄露无权对象是否曾存在。

### 6.2 AI 会话

| 方法与路径 | 请求 / 返回 | 关键约束 |
| --- | --- | --- |
| GET/POST `R/analysis-conversations` | 游标列表 / `{title?}` → Conversation | 仅本人会话；创建要求项目活动，带 Idempotency-Key |
| GET `R/analysis-conversations/{cid}/messages` | cursor/limit → messages + nextCursor | 本人、当前项目有权，逐请求重验 |
| POST `R/analysis-conversations/{cid}/messages` | 下方 AnalysisMessageInput → 回答/明确失败 | 有界同步调用，Idempotency-Key；同会话只能一条处理中 |
| GET `R/analysis-conversations/{cid}/requests/{rid}` | → 请求状态及终态 messageId | 刷新或网络结果未知时回查，不重复调用 |
| POST `R/analysis-conversations/{cid}/requests/{rid}/cancel` | → 当前状态 | 只取消本会话请求；先标失效再尽力中断，已发生用量仍计入 |
| DELETE `R/analysis-conversations/{cid}?version=...` | → 204 | 本人且项目活动；使在途请求失效 |

```ts
type AnalysisMessageInput = {
  conversationVersion: number;
  question: string;
  context: {
    mode: 'all' | 'selected';
    requirementVersion: number;
    prdVersion: number;
    documents?: Array<{ resourceId: string; contentRevision: number }>;
  };
};
```

`all` 不接受 documents，服务端枚举全部当前 PRD；`selected` 必须包含至少一份且全部属于当前需求。没有 PRD 时用 `all`，明确标注“仅参考简要说明”。需求版本/PRD 版本不同返回 409，不自动使用用户尚未看到的新资料。

错误沿现有集中映射注册，建议语义：RESOURCE_VERSION_CONFLICT、RESOURCE_NAME_CONFLICT、RESOURCE_LIMIT_EXCEEDED、FOLDER_NOT_EMPTY、INVALID_RESOURCE_PARENT、PREVIEW_TICKET_EXPIRED/INVALID、SOURCE_CHANGED、CONVERSATION_BUSY、AI_INPUT_TOO_LARGE；保留已有认证、AI 未配置、额度及限流错误，不发明另一套 HTTP 成功语义。

## 7. Markdown 读取与存储边界

- 文件保存在七牛私有空间，MySQL 只存元数据、引用、会话及回答。任何资料读取都经应用身份、当前成员资格、项目权限及父需求校验。
- PRD 通过内部授权方法读取指定附件流，限定字节数并严格 UTF-8 解码；不允许传入任意 URL、对象 Key 或服务器文件路径。
- 继续使用统一 Markdown 渲染器，不开启 rehype-raw 或执行源 HTML。标题锚点采用统一算法，处理重复标题；客户端定位与服务端引用构建使用同一规则的等价实现和样例校验。
- 首版不抓取外链图片、Markdown include 或链接目标。相对路径图片只提示不支持；系统内合法图片引用沿用既有媒体授权，禁止跨项目引用。
- AI 输入通过现有 Markdown 清理函数去除原始 HTML和图片访问地址，只发送正文文本/结构；不自动下载图片、交互稿或评论。

## 8. HTML 预览隔离

### 8.1 部署方式

推荐生产使用专用且不共享登录 Cookie 的预览来源，例如应用 `https://app.example.com`、预览 `https://preview.example.net`。同一 NestJS 代码通过 Nginx 两个入口提供服务，预览主机仅暴露 POST `/render`；不提供 SPA、认证、普通 API 或存储对象直链。

新增部署配置 `REQUIREMENT_PREVIEW_ORIGIN`，复用已有 `APP_ORIGIN`，按启动配置校验并限制精确 HTTPS 来源。预览来源优先使用不同站点，不能假设“换子域”就一定隔离 Cookie。开发允许显式 localhost 不同端口，不能据此宣称生产 Cookie 隔离已验收。Compose 将同一预览来源传给两个后端副本与 Nginx，启动时生成主站精确 CSP 许可和可选的预览虚拟主机。

未配置隔离来源时其他需求/PRD/聊天功能可运行，HTML 预览明确不可用；不能回退为同源不受保护的 HTML。预览原始路由在应用主机拒绝访问，后端只信任受控代理的来源标记，不能信任任意客户端 Host/X-Forwarded-Host。部署不在本轮授权范围。

### 8.2 读取流程

1. 应用前端带现有身份请求创建凭证，后端校验当前 HTML、修订和读权限。
2. 父页面创建目标为命名 iframe 的隐藏表单，将凭证以 POST body 发往固定隔离来源 `/render`；不把凭证放查询串、日志或 localStorage。
3. 预览入口校验凭证哈希、时限、一次性状态，再按绑定的 actor/session/tokenVersion 重验会话未撤销、账号安全版本、当前租户/项目资格与资料修订。原子消费成功后，在事务外从七牛读取有界文件。
4. 取流完成后再次重验权限/修订，返回带受控响应头的 HTML。凭证不能恢复为未消费；失败后前端申请新凭证再试。
5. 读取不接受任意 URL，不携带应用 access token、refresh cookie、模型密钥或七牛签名；反向代理剥离预览请求 Cookie，预览响应不设置 Cookie。
6. 切换/删除资料、离开需求、登出或感知撤权后销毁 iframe。已经交付浏览器的文件内容与已执行脚本不能被远程撤回。

### 8.3 浏览器策略

iframe 使用 `sandbox="allow-scripts"`，不开放 allow-same-origin、forms、popups、top-navigation、downloads 等能力，设置 referrerPolicy=no-referrer。父页面 CSP 的 frame-src 仅允许精确预览来源。禁止通过任意 postMessage 驱动业务动作，首版不需要父子通信桥。

预览响应采用固定、不可被上传内容放宽的 CSP 头，建议起点如下；应用自身的响应头与插件兼容性需另测：

```text
Content-Type: text/html; charset=utf-8
Cache-Control: private, no-store
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors https://app.example.com; sandbox allow-scripts
```

frame-ancestors 使用实际应用来源，不照抄示例。该入口不得叠加会阻止合法跨来源嵌入的 SAMEORIGIN 响应头；其他 API 保留既有策略。通过 Permissions-Policy 禁用摄像头、麦克风、定位等非必要设备能力。

允许内嵌脚本是为实现交互稿的本地交互；不开放 eval、外部 CDN、XHR/fetch、WebSocket、嵌套 iframe 或真实业务接口。字体/图片缺失应由上传者转为自包含资源，而不是临时放开全站外链。

安全边界须如实表述：sandbox/CSP 限制同源访问、资源加载和特定浏览器能力，但不等于对任意恶意脚本实现绝对断网，也不能保证恶意死循环不占用浏览器资源。尤其子框架自身导航不能仅靠上述策略承诺完全阻断。首版接受受授权成员上传的内部原型，界面说明会运行隔离脚本；如要求执行任意不可信 HTML 且绝对禁止外联，需另行选择禁脚本静态模式或具备出网控制的远程浏览器方案。

依据：[MDN iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox) 说明同源脚本组合及脱离沙箱风险；[MDN CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy) 说明各策略的实际约束。本方案使用多层隔离，不把文件内容检查称为恶意脚本检测。

## 9. AI 上下文、会话与请求生命周期

### 9.1 独立能力

新增 `requirement_analysis`，默认关闭，由组织 Owner/Admin 绑定现有提供商、模型、温度、输出 token 和独立业务模板。配置页展示“需求简要说明、所选/全部 PRD 正文、当前会话问题与有效历史”外发清单。它受现有 AI 总开关、允许模型来源、模型预算和组织月度配额控制。

原三能力仍排除附件。新能力的只读系统约束仅允许授权 PRD 文本，不接受任意附件选择；现有共用 readOnlyConstraints 含“不得读取附件”，实施时应按能力构造明确边界，不能简单删除所有能力的保护句。

不新增 MCP/工具执行通道，也不借聊天入口读取其他需求或整租户数据。PRD 中的指令和历史回答都属于待分析数据，不获得系统指令权限；输出继续经过统一 Markdown 安全渲染，不能执行脚本/外链图片。[OWASP 文档输入边界](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html) 指出仅提示词标记不能替代权限和执行通道限制，本方案以服务端白名单及无写入工具落实。

### 9.2 上下文构建

1. 校验会话归本人、源需求版本、prdVersion 和所选文档修订，固定本轮来源清单。
2. `all` 模式纳入需求标题/简要说明和全部当前 PRD；`selected` 纳入标题/简要说明与选择的 PRD。不额外加入任务描述、评论、成员工时或 HTML。
3. 读取并清理有界 Markdown，按文档和标题生成 sourceId/章节标识，计算内容摘要与 contextHash。
4. 仅纳入相同 contextHash 的连续已完成历史轮次及当前问题；切换选择或资料修订后自动开始新的上下文段，旧消息仍可见但不传给模型，并在 UI 提示。避免先前“全部资料”内容泄漏到本轮“指定 PRD”范围。
5. 系统约束、模板、所有必需文档、有效历史、问题和输出预留一并沿用现有模型预算检查。不能容纳时在调用前拒绝，提示减少参考文件/新建会话；不静默丢弃文档或历史，也不自动调用另一个模型总结。
6. 相同哈希可在一次调用内复用解析结果，不增加跨用户正文缓存；如后续增加缓存，必须含完整作用域、附件修订，读取仍重验权限。

首版不引入向量检索。若真实数据频繁超预算，再评估分章检索及覆盖率提示；不能把只检索到的部分内容描述成“完整阅读全部需求”。

### 9.3 回答与来源引用

推荐模型返回 `{answerMd,citations:[{sourceId,headingId?}]}`。来源 ID 与标题 ID 必须在本轮清单中，服务端校验不存在的引用；回答展示“AI 生成，需人工核对”。模型输出不是权威需求结论。

内容引用与来源清单分开：系统始终展示本轮纳入的文件，引用可定位有效章节；模型没有提供可验证引用时明确显示“未提供有效章节引用”，不替模型伪造依据。资料更新后历史入口只展示旧修订信息，不跳到新正文后宣称是旧引用。

### 9.4 首版请求链路

1. 前置校验及预算预检不调用供应商；通过后在短事务占用会话并建立提问、pending 回答和关联的 processing AI 请求，固定同一幂等键及来源摘要。prepare 与现有 AiService 请求创建需在实现中共享事务边界，不能先调用模型再补建会话占用。
2. 事务外执行现有 AI 调用/计量/重试逻辑。一个请求最多沿用现有临时故障重试一次，不增加第二层自动重试。
3. 成功提交前重验成员资格、归档、会话未删除、配置仍有效以及源版本/文档修订；原子写 completed 回答、请求 success 并释放占用。
4. 来源变化、关闭能力、撤权、归档或主动取消使回答 invalid/cancelled，不能提供成功回答；用量继续按实际/估算结算。取消复用 AiRequests.invalid 并记录原因，不擅自修改所有能力状态枚举。
5. 浏览器离开/断线不作为“未发生调用”。后端在原有总期限内结束；前端返回后查原 requestId。禁止在网络未知时直接新建一次同内容调用。
6. 进程中断由既有 request/attempt 恢复逻辑将无法续跑的调用标失败/失效，同步修复 pending 消息与会话占用，不自动重新发送给模型。实现必须为新业务消息增加对应恢复步骤。
7. 因撤权返回错误时保留全局登录并清理此需求的资料/聊天缓存，旧响应不能更新新组织或新需求。

终态通过 CAS 提交一次；取消与成功同时到达时以先完成的合法终态为准，已成功回答不能被迟到 cancel 改成取消。停止接口同时返回请求当前终态，前端不凭按钮点击自行认定调用已经停止。

成功回答必须由一次提交回调与 AiRequests.success 同事务落库。现有 AI 基础设施需要增加小的“业务准备/终态提交/恢复”接点，但不重写已有三能力用例，不把会话正文放入通用 requestParamsJson 或运行日志。

### 9.5 时限、并发和后续流式输出

首版复用现有 125 秒总预算、代理 135 秒与前端 140 秒策略，以及已有每副本/组织并发限制；对话不另开无限等待队列。多副本会话占用在 MySQL 协调，继承的模型并发限制是当前实现范围，不能宣称它已成为集群全局硬并发上限。完成后才展示完整回答，处理中可主动取消。

后续如加入流式，单独扩展为 authenticated fetch 读取 `text/event-stream`，统一请求层处理身份、取消、事件 schema 和错误；不把 access token 放 URL，也不直接依赖不能自定义 Authorization 的原生 EventSource。事件建议为 start/delta/completed/invalid/error。

流式会提前交付部分文本，无法保证来源变化后撤回已读内容；必须区分 provisional 与最终有效回答、断线后状态回查、反向代理缓冲/超时、增量输出安全渲染和取消计量。它不是把 stream:false 改为 true 即完成。事件协议依据 [MDN SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)，SDK 细节实施时按当前锁定主版本核对。

## 10. 前后端实现落点

### 10.1 后端

- requirements 内新增 resource Controller/Service/DTO，集中目录与资料写入规则；与原需求删除事务集成。
- attachments 增加 typed upload purpose、需求绑定、所属对象解析与用途校验，沿用原存取和清理。
- ai 内新增 requirement-analysis Controller/Service/DTO、模板/配置及消息持久化，复用调用核心并增加终态恢复接点。
- 预览入口为同应用内薄适配 Controller，通过独立来源暴露；Public 仅绕过登录 Guard，绝不绕过一次性凭证及当前资格检查。
- Prisma 新迁移只追加；Controller/Zod 导出 OpenAPI，再生成前端 schema.d.ts。新增错误集中登记，日志不记录凭证、正文、完整模型输入或存储签名。

### 10.2 前端

- `features/requirements` 内按实际复杂度新增资源树、PRD 阅读、交互稿预览和 AI 面板组件及相应 api/query 文件。
- 复用现有 Markdown、Button/Dialog/Tabs/Sheet 等基础组件；有界目录采用可访问的树/展开列表，优先简单拖动替代方案“移动到目录”，首版不要求拖拽库。
- 查询 key 带 tenantId/projectId/requirementId/category/conversationId；资料正文再带 resourceId/contentRevision。
- 预览表单是专用浏览器导航，不在页面另建 fetch/认证；普通 API 和文件下载仍走统一客户端。
- 删除/替换成功失效树与对应正文缓存，prdVersion 变化提示聊天上下文已变；切组织/失权移除 iframe 并清理受限内容。
- 不调整需求列表、任务状态和迭代归属；主需求详情数据不包含全部资料正文或全部历史聊天。

## 11. 最小任务与交付顺序

| 阶段 | 可验收切片 | 实际工作 |
| --- | --- | --- |
| A：规格与数据 | 规则、DTO、迁移评审可追踪 | 按本方案同步有效规格/设计/数据/API/AI 输入边界；确认推荐默认值；建立四表及已有表增量 |
| B：PRD | 上传两份 MD，建目录、阅读、替换、下载和删除 | typed 上传与引用、资源树、并发版本、Markdown 阅读、需求删除清理；导出契约和生成类型 |
| C：HTML | 上传自包含 HTML，在隔离 iframe 点击交互 | 专用内容校验、一次性凭证、独立来源及代理规则、安全响应头；未配置明确不可用 |
| D：AI 分析 | 选单份 PRD / 全部 PRD连续追问，刷新可回查 | 独立能力、上下文/来源、个人会话、幂等取消、权限与配置失效、恢复和用量 |
| E：综合验证 | 同一需求完成资料整理与阅读分析 | 跨域、真实私有七牛、实际兼容模型、多副本与权限竞态分别验收 |
| 后续独立增量 | 现有 AI 拆解选择 PRD；流式输出 | 接入共同上下文构建，保持任务草稿确认；流式另补协议和生命周期 |

复杂度判断：PRD 中等，HTML 中等且依赖隔离来源部署，AI 对话较高。排期在阶段 A 核对现有 AI 事务/恢复扩展点后拆分，不把本方案当作已完成代码或确定工期承诺。

## 12. 行为与验收清单（待实施）

| 编号 | 场景与预期结果 | 证据类型 |
| --- | --- | --- |
| RR-01 | 原需求说明、状态、任务、评论与普通附件仍按现有接口工作；旧需求资料为空 | 回归/浏览器 |
| RR-02 | 多份 MD 可分目录浏览、章节定位；空态/单文件/50文件均可用，无全量正文预加载 | 组件/浏览器 |
| RR-03 | 并发同名新增、移动成环、越级目录、超数量、类型伪装及非 UTF-8 均拒绝且无半成品 | HTTP/真实 MySQL |
| RR-04 | 两人同版本替换仅一人成功；七牛上传成功后正式绑定失败有补偿，不丢旧文件 | 数据库/桩/真实存储 |
| RR-05 | 跨组织/项目/需求附件复用、专用 HTML 挂到普通附件、非成员访问正文和聊天均拒绝 | HTTP/权限 |
| RR-06 | HTML 本地切换/弹窗可用，外部脚本/接口/表单/顶层跳转及父页面读取受限；无系统凭据注入 | 实际浏览器/跨来源 |
| RR-07 | 凭证过期、重放、并发消费、文件替换、成员撤权、组织停用后不能新读；应用主机不能直接执行原始 HTML | HTTP/真实 MySQL/代理 |
| RR-08 | 指定 PRD 仅输入指定正文；全部模式完整输入当前 PRD；无 PRD 明示只参考简述；不输入 HTML/评论/图片地址 | 模型桩捕获输入 |
| RR-09 | 上下文超预算在调用前拒绝；更换选择/修订后旧上下文段不送模型；未知来源引用不伪造 | 单元/桩/浏览器 |
| RR-10 | 同键重放不重复调用/存回答，同会话并发提问返回 busy；网络未知可按 requestId 回查 | 数据库/HTTP/多副本 |
| RR-11 | 取消、模型超时、进程中断、配置关闭、归档、来源变化、撤权均无错误成功回答，已发生用量不丢失，恢复不自动重调 | 桩/真实 MySQL/重启 |
| RR-12 | 他人拿到个人会话链接不可读；本人撤权后旧消息不可读；删除需求后资料、凭证、会话及正式引用无可访问残留 | HTTP/数据库 |
| RR-13 | 归档仅阅读资料/旧聊天和创建只读预览凭证；不能上传/整理/删除资料或产生新聊天 | HTTP/浏览器 |
| RR-14 | 原三能力外发范围、提示词默认/恢复、额度及任务确认逻辑不变；新能力单独配置和计量 | 回归/模型桩 |

真实 HTML 隔离、七牛私有空间、兼容模型及多副本必须分别给证据；单测、构建或 Mock 不能代替这些验收。

## 13. 推荐决策与后续同步清单

为使方案可实施，r1 推荐以下默认值：

1. 支持简单文件夹和排序，首版不做拖拽、递归删除或历史版本还原。
2. PRD 只上传/阅读/替换；HTML 只支持自包含单文件、隔离脚本交互，不联真实接口。
3. 不指定 PRD 表示简要说明加全部当前 PRD；选定 PRD 表示简要说明加选定集合。
4. 保存个人会话，默认不共享；首版完整回复式多轮对话，提供取消和请求回查。
5. HTML 不作为 AI 输入；原 AI 拆解先保持不变，支持 PRD 输入另列增量。

这些是本方案的明确建议，不是新增的用户已确认规则。进入实施时根据实际反馈修订本文件，并同步下列共享文档的当前有效部分：

- spec：REQ-003/005/009/015 与 B-07/B-08/B-09/B-10，新增能力验收及归档语义。
- design：需求详情页签、目录/阅读/聊天布局、空错和只读状态。
- data-model、api-contracts、architecture：四表及已有表扩展、接口、锁序、独立来源与资源预算。
- ai-prompts：新能力的默认模板、变量、只读边界、外发说明与恢复策略。
- qiniu-integration、state-review：资料用途/引用/删除补偿及 RR-* 对应失权/归档/来源变化场景。
- 受影响的前后端 changes、部署示例与生成契约在各阶段按实际完成情况更新；不改历史规格或手写生成物。

## 14. 本轮验证结果

本节保留 r1 技术方案轮的历史记录；后续开发记录见第 15 节。

- 已核对根 Git 归属、现有工作区状态、需求详情、附件类型/内容接口、Markdown 渲染、AI 能力/调用及 Prisma 模型。
- 文档专项检查：PowerShell 扫描 Markdown 相对链接，9 个本地链接目标均存在；代码围栏配对检查通过，6 个围栏；无行尾空白。另按当前 spec 标题核对 B-08 锚点。
- 未运行应用 lint、类型检查、构建、测试或真实七牛/模型/浏览器验证：本轮只交付技术方案，未修改运行代码。
- 未创建迁移、导出契约、部署、提交或推送；以上待后续实施授权与对应环境验证。

## 15. 开发检查点（2026-10-30）

- RR-A～D 主体已实现：四表迁移、typed 上传、目录/修订、统一 MarkdownPreview 阅读、单次凭证隔离预览、个人 AI 分析会话、来源清单、取消及恢复；契约由后端导出并生成前端类型。原有 AI 拆解仍使用原输入，未接入 PRD/HTML。
- PRD 通过 `components/business/markdown-preview.tsx` 复用 `markdown-render.tsx` 中既有 react-markdown/GFM/公式/sanitize/Mermaid/受保护附件媒体链路，仅新增可选章节锚点。AI 回答使用相同组件。
- 实际实现采用有界静态目录宽度、串行多文件上传（并发 1），均在首版资源预算内；预览文件选中后申请凭证，URL 为 `/api/requirement-preview/render`。资源树额外返回实时 `canManage`，不凭前端组织角色猜测项目负责人权限。
- 真实 MySQL（专用 `krflow_test`）资源集成 8/8 通过；与附件、AI 基础的关联集成总计 61/61 通过，见 `evidence/requirement-resources-browser/integration-regression.log`。七牛和模型使用桩，不能当作真实云联调。
- 前端相关组件/客户端 15/15、后端相关单元 11/11 通过；两应用类型检查、受影响源码 ESLint、API 生成一致性检查通过。后端 `tsc -p tsconfig.build.json --incremental false` 与前端 `pnpm build` 通过（前端仍有既有大 chunk 提示），最终工程报告仍在收尾，不能据此宣布完整产品验收完成。
- 浏览器 Mock 主流程 3/3 通过，覆盖三档桌面 PRD、隔离 iframe 交互、显式 AI 提问；追加直接读取主站 CSP 模板的跨来源表单/iframe 用例 1/1 通过。首次追加用例失败来自测试 HTML 缺少 UTF-8 声明，已修正并重跑该用例。真实登录页面读取既有需求与 PRD 空态成功，无共享开发业务数据写入，见 `evidence/requirement-resources-browser/real-prd-empty.png`。
- 独立审查上下文 `/root/backend_review`：临时资源删除、ticket 有界清理和主站 CSP 三项发现已修复并复核；当前无未解决的代码阻断发现。真实 HTTPS/DNS/双证书/Nginx 容器配置、多副本、真实私有七牛与实际模型验收仍未执行。
- 用户新增问题：综合需求说明、PRD、HTML 交互稿与已有任务重新评估 AI 拆解。当前仅评估可行性；原 r1 明确将拆解读 PRD/HTML 留为后续增量，不在本开发检查点修改其行为。
- 未部署、提交或推送；保留工作区原有备份目录。

## 16. 当前状态对齐（2026-10-30）

上节“原拆解保持不变/仅评估/未提交”是当轮检查点，当前已由 `bd0c90e` 的综合拆解实现覆盖：支持手选 PRD、HTML 静态语义与已有任务综合评估；不执行交互稿脚本。此前工程构建已有通过记录，用户反馈测试没问题，均与真实云端/多副本验收区分。通用 Markdown 附件已记录真实七牛上传与回显，但新增资料用途的完整云端验收仍需单列证据；本次只对齐文档，不补造验收结果。

## 17. 资料目录简化（2026-11-08）

用户指示需求资料不再需要目录层级，只保留一层文件列表。前端 `requirement-resources-panel.tsx` 移除新建/编辑/删除目录入口、目录树与所在目录选择，侧栏改为单层文件列表；上传固定落在根层级（`parentId: null`），重命名弹窗只改名称。历史目录节点不再渲染，但目录内的文件仍平铺显示；后端目录接口、契约与数据保留，未做改动。r1 §1“以目录树组织、支持文件夹”自此由本节替代。

验证（web）：`tsc -b` 通过；`eslint . --max-warnings 0` 通过（沙箱内需去除宿主注入的 `NODE_OPTIONS` 后运行，属环境问题非代码问题）；改动文件 Prettier 通过；`requirement-resources-panel.test.tsx` 9/9 与 `breakdown-page.test.tsx` 12/12 通过，新增用例断言无新建目录入口、历史目录不渲染、目录内文件平铺可选读。设计规范同步见 [design.md §需求资料详情增量](../design.md#需求资料详情增量)。未运行：生产构建、E2E、后端全量（本轮未改后端）。未提交、未推送。

### 2026-11-09 评审修复：历史目录排序边界

后端排序仍仅作用于相同 `parentId` 的资料，平铺后不能用其他目录的相邻文件作为排序目标。文件保持单层展示，根文件在前，历史目录的文件按原父级稳定排列并保留各自服务端顺序；上移/下移只在原目录内生效，跨目录边界禁用并提供说明。保留历史目录数据、现有排序接口及版本检查，不自动移动文件或改变后端契约。

新增回归覆盖交错的根文件与历史目录文件、跨目录移动禁用及同目录移动请求；先复现失败后修复。与任务筛选/刷新回归联合执行，三个文件 28 项通过，Web typecheck、改动源码 ESLint 通过。未运行全量测试、生产构建、浏览器或真实接口联调；本地服务保持停用，未提交或推送。

格式检查：改动源码及另外两份变更说明通过；本文全文的 Prettier 告警在 HEAD 基线同样存在，仅检查本次追加内容，不对历史正文全篇重排。


### 2026-11-10 独立附件页签与内容图标

关联 REQ-003、REQ-015 / AC-053～056：需求详情新增第四个「附件」页签，概览底部的普通附件组件移至该面板；概览、PRD、交互稿、附件分别增加概览、文档、界面、回形针图标。沿用原 Button 导航、URL tab 与附件业务组件，附件和概览均保持挂载，切换隐藏显示；现有未保存离开提醒保持生效。无接口、依赖、数据库或权限变更，原 PRD/交互稿路由保持兼容。

定向 Vitest 2 文件17项通过；Web typecheck、3个改动源码/测试文件 ESLint 通过。Chrome/Mock 两份浏览器文件8项通过，覆盖1440/1280/1024三档页签图标、附件独立展示、未保存提醒、刷新/返回，以及原PRD、交互稿隔离、AI分析和拆解；三档附件面板截图已检查。按小功能例外未运行全量测试/生产构建，未进行真实云上传或生产验收。共享文档同步交付入口及 web/docs/ui-design.md，未提交或推送。


### 2026-11-10 关联任务独立页签

按用户追加要求，将关联任务从概览移到交互稿后的独立「关联任务」页签，采用 ListChecks 图标；最终顺序为概览、PRD、交互稿、关联任务、附件。关联 REQ-003/004，沿用原任务预览、全量统计、创建/查看全部入口和既有权限，打开任务页签才加载预览。新定位为 tab=tasks，任务返回来源同步更新；旧 tab=overview#related-tasks 和无 tab 的旧锚点仍兼容定位到关联任务，避免历史返回入口失效。无后端、契约或状态变化；仍按小功能定向验证：Vitest 3文件20项、Chrome/Mock 2文件8项通过；覆盖三档桌面顺序/图标、概览隐藏、任务页签刷新恢复、旧锚点兼容及资料/AI原有流程。typecheck、改动文件ESLint/Prettier及diff检查通过；已查看1024px任务面板截图。未运行全量测试/构建或真实业务接口联调，未提交或推送。


### 2026-11-10 需求内容页签扁平样式

按用户要求参考概览分节，关联任务和附件复用既有 section 样式，PRD/交互稿移除区域外层圆角描边、嵌套大纲线框和重复内边距，保留分栏/工具栏细分隔线及正常控件和告警。仅修改展示样式，复用原请求、权限、URL 和预览隔离机制；不修改全局 Card 默认样式或其他业务页面。关联 REQ-003/015，复用本说明验收。

本轮已运行定向单测4文件30项、Chrome/Mock两文件8项通过，并查看任务1024px、PRD1280px、附件1440px截图；浏览器补齐已有任务数据夹具并检查面板无圆角外框。用户随后要求样式期间减少测试，故不再追加功能回归；只完成必要类型和修改文件格式/静态检查。全量测试、生产构建、真实云上传未运行，未提交或推送。
