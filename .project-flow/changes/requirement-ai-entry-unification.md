# 需求 AI 入口合并方案

日期：2026-11-11。状态：基础功能已随 `3d692c6` 提交推送；单列对话 UI 后续调整已获提交推送授权，实际交付以 Git 历史为准，分轮验证见末节；未部署。沿用原拆解独立页面，持久保存本人会话，采用 shadcn 官方 AI Elements Base UI，并支持需求讨论与任务草稿。数据库迁移仅应用于专用 krflow_test，共享开发库和生产库未迁移。

## 目标与边界

需求详情目前有右侧“AI 分析”和独立页面“AI 拆解”：前者保存个人历史但不创建任务，后者能生成并确认任务草稿，但会话临时且不共享分析历史。关联 REQ-003/005、V11-16，以及 B-01/B-05/B-07/B-09/B-10。

需求详情只保留一个“AI 助手”入口，跳转原“AI 拆解”的独立页面。在同一段持久会话中完成需求理解、细节问答、边界/验收澄清、方案讨论、生成任务草稿、编辑确认和查看创建结果。任务执行前的技术方案仍由 SpecFlow 结合本地代码生成，按任务各自保存单份 Markdown；本轮不将其混入需求讨论，也不让网页助手自动执行代码。

交互采用 shadcn 官方 AI Elements 的 Base UI 方案，业务复用现有需求页、个人会话、AI 请求和任务确认能力；不增加通用 Agent、工作流引擎、共享聊天、自动任务创建、自动摘要模型或第三个 AI 能力配置。

## 行为与验收

### 1. 一个入口，复用原拆解独立页面

- 将需求头部原“AI 拆解”替换为“AI 助手”，移除内容页签行上的“AI 分析”。需求详情不再保留右侧 AI 面板；概览、PRD、交互稿、关联任务和附件页签维持原样。
- 复用现有 /organizations/:tenantId/projects/:projectId/requirements/:requirementId/breakdown 路由和页面承载位置，页面名称改为“AI 助手”。在当前浏览器标签页内跳转，顶部保留需求编号/标题与“返回需求”。不另建一个平行助手页面。
- 原拆解页面的聊天、消息、输入、引用、草稿概览和确认区域整体按 shadcn AI Elements 重组。保留现有鉴权、请求、任务校验以及安全 Markdown/编辑器等业务能力，不只更换按钮名称。
- 顶部放历史会话选择、新会话和删除；1440/1280/1024 均为居中的单列对话，参考资料收进输入区的 Trace 折叠入口，无右侧栏和资料/草稿 Sheet。回答使用官方 Bubble outline 卡片变体，沿用组件默认颜色、边框、圆角与内边距，仅调整容器宽度和排版间距。
- 未生成任务时对话区提供需求理解/澄清的空态建议。生成后在来源回复后展示当前任务草稿卡片及保存、创建操作；创建前的确认直接在卡片内展开，资料选择仍可从输入区展开。
- 进入页面优先恢复 URL conversationId 指定的本人会话，否则取当前需求本人最近更新的一条；可切换历史或新建。无历史时先显示空态，首次发送或点击新会话才创建记录。不因打开、刷新或恢复自动调用模型。
- 返回需求保留进入助手前的页签、资料文件/标题定位等 URL 上下文；会话切换和离开时对未保存输入沿用统一提醒。

示意布局：

```text
[返回需求]  AI 助手 · FLOW-R-xx 需求名称
[历史会话 ▾] [新会话] [删除]
────────────────────────────────────────────
用户：这个需求涉及哪些用户角色？
AI 回答卡片：正文 / 来源 / 覆盖评估 / 澄清问题
用户：生成任务草稿
AI 任务草稿卡片：编辑 / 保存 / 创建前确认 / 创建结果
────────────────────────────────────────────
Prompt Input：[参考资料 ▸] 继续讨论需求…
[生成任务草稿] [↑ 发送]
```

### 1.1 UI 明确采用 shadcn 官方 AI Elements

已核对 2026-11-11 的 [shadcn 官方 AI Elements](https://ui.shadcn.com/docs/ai-elements)，使用其 Base UI 版本，适配项目已有 base-nova / React 19 / Tailwind 4 / @base-ui/react。AI Elements 由官方基础组件组合为交互模式，按官方模式和组件源码引入，不能将名称误当成一个必须整体安装的聊天 SDK。

| 业务位置           | 官方 AI Elements 模式                                                                                                                           | 具体组件与落地方式                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 持久会话消息区     | [Chat](https://ui.shadcn.com/docs/ai-elements/base/chat)                                                                                        | Message Scroller 负责消息定位/滚动，Message + Bubble 区分本人提问和助手回答；读取旧消息时保持位置，流式回答时仅在用户位于末端时跟随；整体替换原手写消息列表 |
| 回答正文与消息操作 | [Message](https://ui.shadcn.com/docs/ai-elements/base/message)                                                                                  | MessageContent 内继续接项目安全 MarkdownPreview，保留 Mermaid、表格、受保护附件协议；MessageFooter 放复制/按原规则重试等操作                                |
| 提问、发送和停止   | [Prompt Input](https://ui.shadcn.com/docs/ai-elements/base/prompt-input)                                                                        | 复用现有 InputGroup，按官方模式接文本、资料范围与发送/停止；“生成任务草稿”为独立助手页面同一输入区内的明确动作                                              |
| 引用资料与定位     | [Sources](https://ui.shadcn.com/docs/ai-elements/base/sources) / [Inline Citation](https://ui.shadcn.com/docs/ai-elements/base/inline-citation) | Sources 用 Trace 的折叠结构；行内引用使用官方 Hover Card 模式，定位内部 PRD 与标题，保留修订和授权校验                                                      |
| 候选任务概览       | [Plan](https://ui.shadcn.com/docs/ai-elements/base/plan)                                                                                        | 用 Trace 展示“任务草稿”清单、数量和待确认/已创建状态；展开后承接现有任务字段与 Markdown 编辑器，不把候选项显示成正在执行的正式任务                          |
| 创建正式任务       | [Confirmation](https://ui.shadcn.com/docs/ai-elements/base/confirmation)                                                                        | 使用 Item + Button 的官方确认呈现，展示选中草稿清单；点击后调用现有事务确认能力，不引入客户端自动工具执行                                                   |
| 空会话快捷提问     | [Suggestion](https://ui.shadcn.com/docs/ai-elements/base/suggestion)                                                                            | 提供“澄清验收标准”“检查范围遗漏”等简短建议；由用户主动点击发起本轮讨论，进入页面不会自动请求模型                                                            |

约束：

- 采用官方 AI Elements 模式，安装其实际需要的 message-scroller/message/bubble/trace 等基础组件；不使用过时的 Conversation 名称猜测当前 registry。当前已安装 InputGroup，可直接复用；Message/Message Scroller/Bubble/Trace 等已按 registry 引入，新增 @shadcn/react 0.3.1。
- 官方组件解决呈现与交互；消息持久化、请求恢复、业务确认、权限和版本继续由现有 REST/SSE 与服务端实现。示例中的 useChat/AI SDK 不是本次 UI 合并的前置条件。
- 组件引入前使用 CLI view / add --dry-run 核对依赖和改动，兼容当前 Base UI 主版本，不自动升级全站组件、框架或切换 preset。所需少量 UI 依赖经检查后按需加入并维护锁文件，因此不能预先承诺“零新增依赖”。
- CLI `view message-scroller message bubble trace item` 返回 registry 信息：Message Scroller 声明 `@shadcn/react`，并复用 Button；Trace 复用 Collapsible，Item 复用 Separator。已经过 dry-run 后安装，跳过原 Button/Separator 覆盖；三档 Chrome 验证见末节。
- 官方示例中的模型选择、上传、工具执行、Reasoning 等不整套照搬：模型仍由组织配置；资料仍走已有受保护资源；处理进度只展示真实服务端状态，不伪造推理或执行过程。
- 候选任务和引用是本需求的数据，组件里的示例命令、链接及演示数据不进入真实页面。

### 2. 同一会话中的两类明确操作

| 操作         | 输入与行为                                                                                                                     | 结果                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| 发送         | 用当前问题、会话历史和需求/验收、采用 PRD 持续问答；按明确讨论意图补充原白名单内的静态交互稿或已有任务摘要，澄清细节/边界/验收 | 保存回答与来源引用，不创建正式任务                    |
| 生成任务草稿 | 复用同一会话中的讨论与已保存草稿，按原拆解规则加入项目背景、已有任务和交互稿静态结构，评估任务覆盖和重复                       | 保存覆盖分析与 0～8 条完整候选草稿，等待人工编辑/确认 |
| 确认创建     | 展示选中的标题、描述、优先级、负责人、估算；沿用现有确认规则                                                                   | 1～8 项任务同事务创建，显示任务编号及链接             |

- “发送”和“生成任务草稿”是助手内的动作，不再是两个页面入口。普通讨论不会自动转入任务创建流程；生成草稿也不等于创建任务。
- 输入框有未发送内容时，点击“生成任务草稿”将它作为本轮补充一起发送和保存；输入框为空时，以明确的生成任务请求和已保存上下文发起一轮，不制造空消息。
- 一个会话只维护一组当前任务草稿。继续调整时把人工已保存的草稿一并提供给模型；重新生成前提示会替换当前集合，历史生成结果仍在原回答中可读。
- 发起讨论/生成前如有未保存草稿，提示先保存或明确使用上次保存版本；不得静默丢弃本地编辑，也不能让用户误以为模型已读到未保存改动。
- 归档、已取消、已完成需求及迭代继承沿用原动作规则：归档不能生成/写入；已取消不能生成任务草稿或创建任务；已完成需求新增任务仍须明确确认保留需求完成状态。

### 2.1 对话首先支持理解和完善需求

对话是独立可用的主要功能，不要求用户先拆任务，也不要求每次回答都输出任务草稿：

- 理解需求：解释业务背景、目标用户、角色、核心流程和当前范围；用户可以连续追问“谁能操作”“为什么这样设计”“这个步骤之后会发生什么”。
- 讨论细节：核对字段含义、业务规则、异常分支、权限差异、状态变化和边界条件；区分资料已写明的事实、合理建议和待确认信息。
- 澄清与补充：需求不完整或资料互相矛盾时，AI 给出具体问题；用户在同一聊天回答，后续轮次使用这些补充。不得把未回答的问题自行当成已确认要求。
- 验收讨论：梳理可观察的验收、正反向场景和遗漏点；回答仍是建议，不能自动将需求标为已验收。
- 任务覆盖讨论：按用户明确的讨论意图读取有权的已有任务摘要，解释哪些范围已有覆盖、哪些是缺口；普通需求问答无需每轮装载全量任务。
- 从讨论到拆解：用户明确点击“生成任务草稿”后，复用已讨论的目标、边界、验收和会话补充，生成可编辑任务；用户可继续提问“为什么要这个任务”“这两项能否合并”再调整。
- 用户在会话中补充的内容标为“会话补充”，与 PRD/需求正文原文区分。聊天不会自动覆盖需求描述、验收标准或 PRD；本期不新增 AI 自动写文档或审批动作。

快捷建议可包括“帮我解释这个需求”“梳理用户与流程”“找出需要澄清的问题”“检查验收遗漏”“检查已有任务覆盖”。后者复用拆解上下文中的任务读取与预算策略，但仅讨论时仍不返回可确认创建的任务批次。

### 3. 服务端持久保存，缓存仅加速读取

以已有个人分析会话为存储基础，按 tenantId/projectId/requirementId/ownerId 隔离。默认本人可见，不因创建正式任务自动公开聊天记录。

| 内容                         | 保存策略                                           | 刷新/换设备后的行为                  |
| ---------------------------- | -------------------------------------------------- | ------------------------------------ |
| 已发送提问与最终回答         | 服务端保存；回答带请求与完成/失败/取消状态         | 可分页恢复历史                       |
| 引用资料和来源修订           | 随回答保存实际采用的来源清单                       | 查看当时来源，同时提示当前资料变化   |
| 模型生成的任务草稿           | 完成校验后自动保存到当前草稿集合                   | 自动恢复，不重新调用模型             |
| 人工编辑、移除和勾选草稿     | 点击“保存草稿”持久化；显示未保存/保存中/已保存状态 | 恢复最后一次成功保存的内容           |
| 创建结果                     | 保存原请求对应的任务编号/ID                        | 可回读结果并跳转任务，不重复创建     |
| 输入框未发送文字和未保存编辑 | 首版为页面本地状态；离开时复用未保存提醒           | 不承诺恢复尚未保存的输入             |
| 流式预览片段                 | 临时显示；不视为完整回答或可创建草稿               | 恢复请求状态，不将残缺文字当成功结果 |

- 直接点击“确认创建”可将当前人工编辑内容、草稿修订检查与任务创建一次原子提交，不强制先点一次“保存草稿”。
- 刷新或返回时回读原 requestId；原请求仍处理则显示处理中，成功读取保存结果，失败/失效显示真实原因。断线不等于取消；主动取消才终止原请求。平台进程中断沿现有恢复规则记失败/失效，不承诺自动续跑。
- 一个会话共享一个 inFlightRequestId，不能同时启动讨论和拆解。处理期间旧草稿可阅读，禁止替换/修改/确认，避免模型结果覆盖用户修改。
- 正文留在受保护业务表中；浏览器使用带租户/项目/需求/会话作用域的 Query 缓存，不用 localStorage 存权威聊天或凭据。权限撤销后禁止读取并清理受限缓存。

### 4. 来源变化与失败处理

- 每轮固定需求版本、采用 PRD 修订和实际来源；拆解额外固定已有任务集合和交互稿静态来源。历史来源与本轮来源分别记录，旧回答不能冒充最新事实。
- 需求、PRD 或关联任务变化后，旧聊天仍可阅读，但当前任务草稿标记“来源已变化”，不能确认创建；用户需重新读取并评估/生成，不能只换版本号强行提交。
- 修改参考资料不删除会话；新选择作用于下一轮，不改变已保存草稿绑定的资料范围。旧草稿注明原范围，实际来源发生变化才标记失效；重新生成成功后替换为新范围的草稿。不同上下文段不能把旧资料结论当当前事实。
- 来源超预算沿现有预检拒绝，提示减少参考资料/开启新会话；不静默丢弃必要历史、截断必需资料或另调模型摘要。全部消息仍可保存和阅读，不代表全部历史必须无限制发送模型。
- 409 保留本地编辑并提供重新核对入口；网络结果未知先回读原请求，不换新幂等键盲目重发。生成失败不清除上一份已保存草稿；新草稿成功且来源仍有效时才替换。
- 同一草稿批次成功创建后显示“已创建”及任务链接，不能通过新键重复创建该批次；如需补充任务，重新读取正式任务再生成下一批。

## 契约与数据影响

以下契约与数据结构已实施；API 生成物已同步，Prisma migration 已生成并保存在工作区但仅在专用测试库验证。

### 1. 数据库：只扩展已有两张会话表

新增一份 Prisma migration，采用以下字段；不建立第二套聊天、草稿或流程引擎表。

| 表                         | 新增字段                                               | 作用与迁移方式                                                |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| RequirementAiConversations | `currentDraftJson Json?`                               | 当前一组草稿、选中项、来源和创建结果；旧会话为 null           |
| RequirementAiConversations | `draftVersion Int @default(0) @db.UnsignedInt`         | 草稿独立乐观锁；生成替换、保存、确认成功各加 1                |
| RequirementAiMessages      | `intent String @default("discussion") @db.VarChar(16)` | discussion / breakdown；旧分析消息自然归为 discussion         |
| RequirementAiMessages      | `payloadJson Json?`                                    | 保存校验后的结构化生成结果，旧消息为 null，原 Markdown 不改写 |

保留现有 `version`、`nextSequence`、`inFlightRequestId`、消息序号唯一约束及本人会话索引。会话 version 保护发消息/删除等生命周期，draftVersion 单独保护草稿；普通讨论不增加 draftVersion。

`currentDraftJson` 由服务端 Zod 校验，固定结构：

```ts
{
  schemaVersion: 1,
  sourceRequestId: string,
  sourceMessageId: string,
  sourceVersion: number,
  sourceSnapshot: BreakdownSnapshot,
  state: 'pending' | 'confirmed',
  drafts: Array<{
    draftId: string, // 服务端为本批候选分配 UUID，重新生成产生新 ID
    title: string,
    descriptionMd: string | null,
    priority: 'P0' | 'P1' | 'P2' | 'P3',
    assigneeId: string | null,
    estimateHours: string | null,
    sourceIds: string[]
  }>,
  selectedDraftIds: string[],
  confirmation: null | {
    confirmedAt: string,
    createdTasks: Array<{ draftId: string; id: string; code: string }>
  }
}
```

- 模型不能输出负责人；初始 assigneeId 为 null，人工可选值沿用现有任务权限和成员校验。估算仍为十进制字符串，沿用 taskCreate 的校验。
- 每批 0～8 个候选，选中 ID 必须属于当前候选且不重复。来源请求、快照、draftId、sourceIds 均由服务端绑定，客户端不能覆盖或新增伪候选。
- `payloadJson` 保存 `{schemaVersion:1, intent, output, confirmation}`；output 为本轮已校验的原始结果，不随人工编辑改变。确认时只补写一次 confirmation，使当前草稿被下一批替换后，旧回答仍能回读对应任务。人工当前草稿只保存在 currentDraftJson，不制作完整修订历史。
- 讨论 output 为 answerMd/citations；拆解复用 answerMd/questions/drafts/assessment。实际资料清单仍在 sourceManifestJson，并扩展来源类别以表达需求、PRD、静态交互稿和任务引用；任务引用绑定真实 taskId/version，不将模型编造的链接作为来源。
- 最终回答、结构化结果、当前草稿与 AiRequests success 同事务提交。requestParamsJson/幂等记录/日志只存关联 ID、输入哈希和必要来源元数据，不存聊天或草稿正文。正文仍位于受保护的会话业务表。

### 2. 上下文：共享历史，分别校验本轮事实

目前分析会话按 contextHash 取连续历史，而拆解的 hash 还包含项目/任务/交互稿。直接复用两个 hash 会让“讨论 → 生成任务”丢失历史，因此明确分为两个用途：

| 标识             | 内容                                                                                                 | 用途                             |
| ---------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------- |
| historyBasisHash | 当前需求版本、PRD 集合版本、资料选择模式和实际选中 PRD 的 ID/修订；不含 intent 与额外任务/交互稿集合 | 判断哪些历史属于同一资料上下文段 |
| validationHash   | 本轮实际读取的全部事实指纹；拆解继续采用 BreakdownSnapshot 的项目、需求、资料与任务集合              | 模型提交和草稿确认时重验来源     |

- historyBasisHash 放入 sourceManifestJson，沿用消息 contextHash 记录本轮 validationHash，不再用该列直接截断跨意图历史。旧消息从已有 manifest 推导历史基准，无需重写历史正文。
- 服务端从数据库读取当前上下文段内已完成且正确配对的用户/助手消息，再加入当前提问；不接收前端提交的权威 assistant 历史。失败/取消回答不成为成功历史。
- 讨论默认读取需求描述、独立验收字段和采用的 PRD。`includeLinkedTasks` / `includePrototypes` 明确控制可选资料；“检查已有任务覆盖”等快捷动作设置对应选项，不让模型自行执行工具或扩大读取范围。任务上下文采用现有字段投影，不另调模型摘要；交互稿只读静态结构。
- 两种操作都可读取当前**已保存且待确认**的人工草稿，用来解释任务或继续调整；来源已变化的草稿明确标为待核对资料，不能当成需求原文事实。构建上下文时记录草稿版本，prepare 再检查该版本，防止构建与发送之间读到过时编辑。
- 拆解强制读取项目背景、关联任务及静态交互稿，复用 BreakdownContextService 的构建/校验和输出来源检查，并加入本会话讨论和上述草稿。旧批已创建的内容作为正式任务处理，不当待创建草稿再传入。
- 新增任务生成动作始终返回完整 0～8 条候选集合；0 条是有效评估结果，可显示澄清问题或已有覆盖说明。普通讨论无论回答内容如何都不替换当前草稿。
- 首版保留每会话最多 200 条消息（100 轮）的现有上限。将当前上下文段历史、已保存草稿与必需资料整体纳入 512KiB 预检及所选模型 token 预算检查，不能通过仅取最近 20 条静默丢失约定；超限提示减少资料或新建会话，旧历史仍可分页阅读。关联任务沿现有 1000 项上限，超过即拒绝，不只读第一页假装完整。
- 同步 AiService 的 permittedParams、templates.ts 的变量白名单/默认模板/系统约束与配置页虚拟预览；讨论增加所需的 project/linked_tasks/current_drafts，拆解增加 current_drafts，按开关提供可选事实。保留 answerMd 为首字段的流式协议，Markdown 输入仍走 modelMarkdown 清理。自定义模板也必须补齐系统要求的上下文，不能只改前端提示词。

### 3. REST / SSE 契约

基础路径记为 `C = /api/tenants/:tenantId/projects/:projectId/requirements/:requirementId/analysis-conversations`，保留 analysis-conversations 名称以兼容原 API。新增接口由 Controller/Zod 定义并生成 OpenAPI，不手写生成类型。普通 JSON 沿项目统一响应外壳，SSE 保持原生流。

| 方法与路径                                        | 请求关键字段                                                                                                | 返回与行为                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GET / POST C                                      | 原分页 / title + Idempotency-Key                                                                            | 复用列表与创建；新会话默认名为“AI 助手”，旧标题保留；会话摘要增加 draftVersion                                                   |
| GET C/:cid/messages                               | 原 cursor / limit                                                                                           | 原消息分页；增加 intent/payload，返回 conversation version、draftVersion、inFlightRequestId                                      |
| POST C/:cid/messages；POST C/:cid/messages/stream | 下方统一发送 DTO + Idempotency-Key                                                                          | 普通 / SSE 共用同一生成用例，客户端不能同时发两次；discussion 仍为旧客户端默认值                                                 |
| GET C/:cid/requests?key=...                       | 原发送幂等键                                                                                                | 新增按原键回查，用于 started 帧之前断线；只返回本会话、本人的请求                                                                |
| GET C/:cid/requests/:rid                          | 原请求 ID                                                                                                   | 保留；按消息 intent 定位原 feature，不再写死 requirement_analysis                                                                |
| POST C/:cid/requests/:rid/cancel                  | 原取消接口                                                                                                  | 保留；终止对应 feature 的原请求，终态调用不制造新请求                                                                            |
| GET C/:cid/draft-set                              | 无                                                                                                          | 返回 draftVersion、draftSet、sourceState（current / changed）、changedReasons；无草稿时 draftSet 为 null；sourceState 为派生信息 |
| PATCH C/:cid/draft-set                            | `{draftVersion, drafts, selectedDraftIds}`                                                                  | 原子保存人工编辑，返回新 draftVersion 和草稿；版本旧为 409                                                                       |
| POST C/:cid/draft-set/confirm                     | `{draftVersion, sourceRequestId, drafts, selectedDraftIds, confirmCompletedRequirement?}` + Idempotency-Key | 同事务保存本次编辑并创建选中任务，返回原批次应用后的 draftVersion、draftId→任务映射；回读当前草稿                                |
| DELETE C/:cid                                     | 原 version                                                                                                  | 保留本人逻辑删除；清空当前草稿并失效/取消在途请求，正式任务独立保留                                                              |

发送 DTO 明确为：

```ts
{
  intent?: 'discussion' | 'breakdown', // 默认 discussion
  conversationVersion: number,
  draftVersion?: number, // breakdown 必填，防止覆盖另一页保存的新草稿
  question: string, // trim 后 1～8000 字；空输入点击生成时由 UI 填明确生成指令
  context: {
    mode: 'all' | 'selected',
    requirementVersion: number,
    prdVersion: number,
    documents?: Array<{resourceId: string; contentRevision: number}>,
    includeLinkedTasks?: boolean, // discussion 默认 false
    includePrototypes?: boolean // discussion 默认 false
  }
}
```

- all 不接受 documents；selected 要求 documents 数组，0～50 项，空数组表示只采用需求简述，不伪造 PRD。PRD 修订、当前权限与预算由服务端检查。breakdown 的额外任务/交互稿范围强制启用，不能由 false 绕过。
- 保存/确认的 drafts 仅接受当前 draftId，以及 title/descriptionMd/priority/assigneeId/estimateHours。允许移除候选，不允许新增未知 draftId、改来源或提交 requirementId/iterationId/status；迭代和需求归属从服务端当前需求继承。
- 生成请求状态返回 `{requestId,status,messageId,errorCode,intent,conversationVersion,draftVersion}`。SSE 沿用 started/preview/reset/completed/error；preview 只显示 answerMd。completed 后回读持久消息与草稿，不能把预览解析为可创建任务。
- 读取、保存和确认都重验 tenant/project/requirement/owner，响应为 private/no-store。权限撤销后拒绝读取正文；不能靠缓存、幂等结果或旧 SSE 绕过。

### 4. 并发、幂等与原子确认

| 操作           | 条件与写入                                                                                                                                                                       | 冲突处理                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 开始讨论/拆解  | prepare 事务检查会话 version、无 inFlight；拆解另检查 draftVersion；预占两条消息序号，写 user completed / assistant pending，设置 inFlight 并增加会话 version                    | 409 VERSION_CONFLICT / CONVERSATION_BUSY，不开始模型调用     |
| 生成成功       | 提交前重验实时权限/归档/来源及原 inFlight；写回答、payload，拆解才替换草稿并增加 draftVersion；释放 inFlight，增加会话 version，并写请求 success                                 | 来源变化记失效，旧草稿保留，不能落部分成功                   |
| 保存草稿       | 无 inFlight、当前批 pending、draftVersion 一致；保存允许编辑的字段/勾选并增加 draftVersion                                                                                       | 409 保留本地编辑；来源已变化可以保存核对用编辑，但仍不能确认 |
| 确认创建       | 无 inFlight、当前批 pending、draftVersion/sourceRequestId 匹配；来源及原确认业务规则均通过；1～8 条任务、当前草稿 confirmed、历史消息 confirmation 和请求 confirmedAt 同事务写入 | 任一失败全部回滚；本地编辑保留                               |
| 失败/取消/超时 | 复用现有请求终态和 reconcile，结束 pending 消息并释放会话占用                                                                                                                    | 不增加草稿版本，不覆盖上一组草稿，不自动重新生成             |

草稿持久状态只有 pending / confirmed；无草稿为 null，“未保存”只在本地，“需重新生成”由来源指纹比较派生，不新增可被手工改回的 stale 状态字段。0 候选 pending 可阅读但不能确认。

幂等分为发送登记与正式确认两层，均在实时鉴权之后处理：

1. 发送以 `ai.assistant.message` 作为跨 discussion/breakdown 的统一登记 scope，绑定 actor、完整会话路径和发送 DTO 的规范化哈希。复用 idempotency_keys，登记结果只存 requestId/消息 ID，不存正文。登记与 AiService.prepare 的请求、消息、会话占用同事务提交；不能在事务内等待模型。
2. 发起模型前先查原键登记，完全相同的请求返回原请求状态；同键改 intent/问题/版本/来源返回 IDEMPOTENCY_CONFLICT。并发首次提交在 prepare 中争用同一登记，失败方回滚其请求及用量写入；相同输入回读胜出请求，不再次调用。保留 AiRequests 原 feature/key 校验，并从登记/持久请求读取已绑定信息，不能在重放时按最新资料重算请求而误变成新调用。统一登记沿原 7 天窗口；窗口外先按已有消息/请求核对，不承诺清理后的幂等键永久有效。
3. 确认用 `ai.assistant.confirm`，绑定原草稿版本、来源请求和本次编辑/勾选。原键原参返回该批原创建映射，即使当前已切换下一批也不覆盖它；同批改新键仍由 confirmedAt / confirmed 拒绝重复创建。重放仍重验当前访问，不重新执行原批来源校验或版本写入。

提取 AiBreakdownService 的 `confirmInTransaction(...)`，由旧确认入口和新草稿确认入口共用任务创建、来源快照、标题重复、负责人、完成需求确认、迭代继承与审计规则；只有事务包装/幂等路径与新草稿版本保护不同。确认入口沿既有项目/配置/迭代/需求保护顺序取锁，再锁会话及该批请求，不能先锁会话再反向升级项目锁；并发集成用例检查与生成/取消的竞争。

旧 confirm-breakdown 对已绑定会话的请求直接拒绝，要求走新草稿接口，不能旁路草稿版本；无会话的历史请求保留原确认与重放。已生成数量校验仍取服务端记录，不能靠前端伪造候选数量。

### 5. 连接断开与请求取消分开

当前 ai-stream-response.ts 在输出连接 close 时会 abort。新增显式的持久会话选项，仅由统一助手启用，其他能力默认行为不变：

- 断网、刷新、离页只解除当前 SSE 订阅，不把业务请求标取消；停止写已关闭的流，解除 drain 等待与 heartbeat，仍保留生成超时保护。模型最多运行到现有 deadlineAt / provider 超时，不能无限后台运行。
- 当前进程内继续完成已有受限调用并按原事务保存。新页面从会话 inFlightRequestId / 原键恢复，每 2 秒查询请求状态，终态再读消息与草稿；不重建第二次模型调用，不实现断点重播 SSE。
- 用户点击“停止”必须调用 cancel API；关闭前端 AbortController 只关闭订阅。取消沿现有数据库失效、进程内中断及提交前检查处理，确保另一个副本接收取消也能阻止结果提交。
- 进程重启或超期沿 AiService 的过期恢复与会话 reconcile 将请求/消息收为真实失败或失效并释放占用；不新增队列、不承诺进程崩溃后续跑，也不把缺少完整结果的请求标成功。

### 6. 后端模块依赖与前端文件落点

现有 AiBreakdownModule 单向依赖 AiModule。不能让 AiModule 反向导入它制造循环；这次将同属 ai 目录的拆解注册合并进 AiModule：增加 TasksModule，统一注册拆解 Controller/Service/BreakdownContextService 和当前草稿服务，AppModule 移除 AiBreakdownModule；所有引用迁完后删除旧薄模块。服务依赖仍单向，不用 forwardRef 掩盖循环。

| 范围/文件                                                                                                                       | 明确职责                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| server/prisma/schema.prisma、prisma/migrations                                                                                  | 上述四个字段的向后兼容迁移，旧消息保留                                                             |
| server/src/modules/ai/requirement-analysis.controller.ts、service.ts、dto/requirement-analysis.dto.ts                           | 原会话入口扩展：意图分发、历史、发送幂等、回查/取消与持久提交；内部旧命名先保留以缩小无关改名      |
| server/src/modules/ai/requirement-assistant-drafts.service.ts（新增）                                                           | 当前草稿读取/保存/确认；同一原 Controller 增加草稿路由，不建立通用草稿框架                         |
| server/src/modules/ai/ai-breakdown.service.ts、breakdown-context.service.ts                                                     | 提供可复用的生成准备/校验与 confirmInTransaction；旧入口和会话编排共同调用，不反向依赖个人会话服务 |
| server/src/modules/ai/ai.module.ts、ai-breakdown.module.ts、server/src/app.module.ts                                            | 统一 DI 注册，移除重复薄模块                                                                       |
| server/src/modules/ai/ai-stream-response.ts、ai.service.ts、templates.ts 及现有配置预览                                         | 持久订阅选项、必要的幂等接点、白名单与两份模板；继续复用额度、供应商、重试、输出校验及恢复         |
| web/src/features/requirements/breakdown-page.tsx                                                                                | 继续承载旧路由，内部替换为助手页面组合，不增加平行路由；URL 可带 conversationId                    |
| web/src/features/requirements/requirement-workspace.tsx 及现有需求详情操作区                                                    | 删除原 AI 侧栏和双入口连接，保留唯一跳转及安全 returnTo                                            |
| web/src/features/requirements/requirement-assistant-api.ts、requirement-assistant-schemas.ts 与原 resource-api/resource-queries | 新增草稿请求/校验，复用原会话 API 与完整作用域 Query；不复制已有请求层                             |
| web/src/features/requirements 下局部助手组件                                                                                    | 按实际复用拆成对话、输入、草稿面板；用官方 AI Elements 组合业务，不预建组件框架                    |
| web/src/components/ui 下官方组件、web/package.json / pnpm-lock.yaml                                                             | 通过 CLI 按需添加，检查 Base UI 兼容，保留现有全站样式                                             |
| server/openapi.json、web 对应快照与生成类型                                                                                     | 从 Controller/Zod 导出后按脚本同步，不手工改生成文件                                               |

前端的服务端状态缓存统一用 TanStack Query，数据库是持久来源；查询 key 带 tenant/project/requirement/conversation 完整范围。RHF/Zod 承接当前人工编辑；服务端刷新不能覆盖 dirty 表单，409 提供核对与重新载入。发送前保存本次 key/DTO 作为当前页面内的操作记录，网络未知先回查；刷新依靠服务端会话 inFlight，不依赖本地凭据或 localStorage。

读取旧消息时分页与滚动锚点由 Message Scroller 配合 Query，流式只维护临时预览。切换需求/租户/会话取消前端订阅并隔离旧响应；服务器已登记调用按持久策略结束，不能把结果写到新页面。未发送文字或 dirty 草稿沿用既有 UnsavedNavigation 提醒。

### 7. AI 配置与旧入口兼容

- 首版合并用户入口和历史，保留 requirement_analysis / breakdown 两个既有能力配置，讨论和生成草稿分别复用原模型/模板，不新增第三能力或静默迁移管理员配置。
- 同一会话历史贯通，两种操作共享资料选择与引用底座；讨论按明确意图采用资料，任务生成仍按原白名单加入额外上下文。同步两份模板和合法输入字段，以支持需求解释、追问澄清、会话补充及任务覆盖讨论；不依赖前端拼接提示词绕过服务端输入约束。
- 不因某一个能力未配置而禁止打开整个助手：允许查看历史，并针对“发送”或“生成任务草稿”分别说明不可用原因。
- 保留原 /requirements/:id/breakdown URL，并由它承载统一 AI 助手，不再重定向回需求详情。已有 conversationId 可在此页恢复本人历史；旧需求页显式 AI 会话深链兼容跳转到该独立页面，普通需求详情链接维持原行为。
- 旧分析会话完整保留。以前未持久化的拆解会话无法凭空恢复；不从审计或统计数据伪造旧聊天。已创建任务及旧请求确认结果保持原状。

### 8. 与现行规格的差异

现有 requirement-breakdown-conversation.md 明确拆解聊天临时、离开不恢复；B-10 的拆解草稿临时边界也需同步调整。用户本轮已明确会话可持久保存，本方案将其作为合并的一部分。已同步 spec 的 REQ-005/B-10 及相关增量要求、design、ai-prompts、state-review 的 ST-18/ST-21、Web UI 规范中相关说明；拆解持久化不顺带改变风险建议等其他能力的临时结果规则。历史记录保留，交付入口/progress 按真实实施和验证结果追加，本轮追加真实实现和验证记录。

## 最小任务

按依赖顺序实施，每步以一个可回读的行为验收，不先做整页空壳：

1. **会话纵向切片**：新增兼容字段、统一 ai 模块注册、发送 DTO / 历史基准及模板；打通“讨论后生成草稿 → 持久消息/草稿回读”。检查旧讨论接口不带 intent 仍正常。
2. **写入与恢复切片**：草稿保存/确认、事务复用、旧入口阻断旁路、原键恢复及主动取消；实现连接断开后有界完成，并用真实专用 MySQL 验证版本冲突/同批幂等/整体回滚。
3. **契约及页面切片**：导出 API 并生成前端类型；CLI dry-run 后添加所需官方组件；原 breakdown 页面整体替换为统一助手，删除旧分析侧栏连接，接入历史、资料、讨论、草稿和创建结果。
4. **兼容交付**：旧分析会话/深链、未配置能力、三档视口与安全 Markdown；同步当前规格及交付记录。按本功能跨前后端和权限/状态变化范围运行完整工程检查，真实模型质量/代理/多副本结果另列，不以 Mock 代替。

## 验证结果

### 基础功能落地（`3d692c6` 的验证快照）

- 两张已有会话表新增四字段，兼容原分析记录；同一会话贯通讨论、完整任务候选、人工保存与正式创建。普通讨论不替换草稿，历史生成结果和创建映射可读。
- 增加草稿 GET/PATCH/confirm 和按发送键回查；复用原配额、供应商、输入预算、输出校验和任务创建事务。保存/确认及跨意图发送校验版本与幂等，旧确认入口拒绝绕过新会话。
- 统一 AI 模块注册；删除 AiBreakdownModule 薄模块和旧 RequirementAnalysisPanel，保留旧 REST/路由兼容。
- 添加官方 UI 源码 Message Scroller、Message、Bubble、Trace、Item、Collapsible、HoverCard，新增 @shadcn/react 0.3.1；保留 Button/Separator，复用 InputGroup、统一安全 Markdown、成员选择和编辑器。
- 原 /breakdown 页面整体替换为助手；唯一入口允许未配置能力时阅读历史，返回保留页签。草稿辅助区在 1024 使用 Sheet，未保存保护常驻，不随 Sheet 卸载。
- 修复删除后的缓存回选和离页保护竞态：先刷新本人列表，再清理当前会话；共享离页拦截读取 layout 阶段提交的注册项，避免已确认删除后仍采用上一轮 dirty 闭包。没有新增全局绕过开关。
- sources 历史基准独立于全量事实校验指纹；历史保留原生成草稿，模型同时采用当前已保存编辑。共用已读取的 PRD 文本，避免一次生成重复下载；50 份 PRD、1000 关联任务、200 条消息和输入预算均有界。
- SSE 断开与主动取消分开；断开后继续有限调用，回查恢复结果；未实现崩溃续跑、后台队列或 SSE 断点重播。历史失败可按需回查原请求原因。

### 实际检查

| 检查                                              | 实际结果                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Server `pnpm test`                                | 24 文件、95 项通过                                                                                                                    |
| MySQL `ai-streaming.integration-spec.ts`          | 19 项通过（含新持久会话、编辑保存、旧入口旁路拒绝、并发确认、来源变更、跨意图幂等、0 候选与断线恢复）                                 |
| MySQL `requirement-resources.integration-spec.ts` | 独立复跑 16 项通过；此前两文件合跑 34/35，一项在创建上传夹具时返回 503，该单项及整文件复跑通过，不将多轮累加为一次全绿                |
| Web 助手单测                                      | 10 项通过，覆盖历史恢复/失败原因回查、讨论与生成分离、显式 PRD、流式预览、人工保存/确认、409 保留、来源失效、未知结果、删除与离页保护 |
| Web `pnpm test`                                   | 74 文件，436/437 通过；唯一失败为已有工作台分页断言，不修改无关工作台实现                                                             |
| Chrome / Mock                                     | 两文件 11 项通过；含 1440/1280/1024、流式停止、刷新、保存/创建、返回页签、Sheet 关闭后 dirty 保护和删除恢复；已查看截图               |
| 两端类型 / ESLint / 生产构建                      | 两应用 typecheck / lint / build 均通过；Web 构建保留大 chunk 提示                                                                     |
| OpenAPI / Web `api:check`                         | Server openapi:check 与 Web api:check 通过，生成链一致                                                                                |
| Prisma                                            | generate / validate 通过；迁移 `20261111100000_requirement_ai_assistant` 仅应用 krflow_test                                           |

浏览器最初因缺少 Playwright 配套 Chromium 无法启动，改用机器已有 Chrome 完成验证。中间回归发现并修复 1024 Sheet 卸载导致的 dirty 保护丢失，以及保存/删除后路由读取旧拦截快照；最终结果单列，不隐去失败轮次。

### 交付边界

- 用户已授权本轮提交和推送，实际交付以 Git 历史为准；未部署或迁移共享开发/生产数据库。运行本功能的环境须先部署本次及其前置迁移。
- 模型为受控桩，浏览器为 Mock 契约回归；未执行真实供应商质量验收、生产云、代理断流或多副本环境验收。没有使用 MCP。
- 全目录 format 检查仍含未改动的历史指南/样式文件；改动文件单独检查，旧迁移历史保持原状。
- 根共享文档变更：本说明、spec、design、state-review、ai-prompts、tech-selection、delivery-status-sync、progress；Web README/ui-design 同步入口与组件规则。

## 2026-11-11 单列对话与官方组件 UI 增量

沿用 REQ-003/005、V11-16，仅调整原助手页面的展示与交互。用户要求将原右侧功能融入对话、回答使用卡片、整个对话区遵循 shadcn 官方 AI Elements。前述基础功能的全量验证为前次快照，本节单列当前结果。

- Chat：沿用官方 MessageScrollerProvider → MessageScroller → Viewport / Content / Item / Button 结构；用户消息作为 scrollAnchor，对话单列居中，无常驻右栏、资料 Sheet 或额外聊天入口。
- Message：用户使用 Bubble muted，AI 正文与结构化内容使用 Bubble outline 卡片；名称在 MessageHeader，复制操作在 MessageFooter + Tooltip。流式临时预览使用相同卡片，仍明确标注临时状态。
- Sources：Trace + TraceCollapsible，展开后为 Trace 中的来源链接；链接包含标题与新标签页提示，保留来源修订检查，不允许打开失效资料。
- Prompt Input：InputGroupTextarea + block-start / block-end Addon；资料范围选择在上方折叠区，底部圆形图标发送/停止按钮。Enter 发送、Shift+Enter 换行，中文输入法组合状态不提交；组织模型与已有资料能力维持原样。
- 当前草稿紧跟来源回复；历史批次仍可回看。加载更早回复导致草稿移位时使用稳定同级 key，保留正在编辑的字段。编辑沿用既有 Field/RHF/Zod、MarkdownEditor 和成员选择，不添加示例里的自动工具执行。
- Confirmation：采用官方 Item outline + ItemContent / ItemTitle / ItemDescription / ItemActions + Button，在草稿卡片内审阅和确认，不再弹创建 Dialog。审阅时锁定编辑与新生成；远端版本变化继续阻止确认并保留本地输入。

无服务端、接口、权限、状态表、数据库迁移或依赖变化；复用已有保存、版本冲突、幂等创建和离页保护。

本轮针对性验证：助手单元 11 项通过；Chrome/Mock 8 项通过（1440/1280/1024 的流式停止、草稿保存/刷新/创建、会话恢复/删除），卡片样式中间复核 3 项独立通过，不累计为一次结果。最终官方输入与来源结构调整后，Chrome/Mock 8 项重新执行全部通过，含 Enter 发送与 Shift+Enter 换行。Web 类型、改动文件 ESLint 与前端代码格式检查通过；已查看三档截图。共享 design、delivery-status-sync、progress 的既有格式差异保持原状。按样式调整范围未运行全量测试和生产构建，未做真实模型或后端联调。本增量已获提交推送授权，实际结果以 Git 历史为准；未部署。

共享文档同步：本说明、design、delivery-status-sync、progress；Web ui-design 同步当前页面规则。

### 对话面板外观微调

按用户确认，对话消息与输入区统一置于浅色背景、圆角和外边框面板；输入区保留 InputGroup 边框，加最小阴影，内部透明且禁用/暗色状态不叠加底色。仅修改页面局部 class，通用组件与业务行为不变。验证单列：改动页面 lint/格式、单个 1024px Chrome/Mock 草稿保存与确认流程；未重跑全量单测、构建或后端检查。以上检查通过（Chrome/Mock 1 项），已查看面板截图；已获提交推送授权，实际结果以 Git 历史为准。
