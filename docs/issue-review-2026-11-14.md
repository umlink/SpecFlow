# 代码问题清单（2026-11-14）

<!-- cSpell:ignore colwidth tmpfs krflow specflow aiflow qiniu -->

> 审查基线：`dev-hotfix` @ `c169dfd`（工作区干净）
> 审查范围：`server/src`、`web/src`、`deploy`、根/子应用文档与脚本
> 审查方式：多角度静态审查（缺陷、回归、契约、并发、效率、规范、部署）+ 关键路径人工复核；执行了后端构建（`openapi:check` 触发）与前端 `api:check`，未运行测试套件和前端生产构建
> 结论：项目可以正常启动并跑通主流程，未发现“开箱即崩”的启动缺陷；较明显的问题集中在最近 `testing` / AI / Markdown 重构的**并发、契约与超时边界**，共 38 项（P1 8 项、P2 20 项、P3 10 项）。

严重度定义：

- **P1**：数据丢失、功能不可用、并发错误，建议优先修复
- **P2**：特定条件下出错或体验明显受损，建议本迭代修复
- **P3**：可维护性、重复实现、死代码等，随相关改动清理

置信度：**已确认** = 已通读完整调用链；**待验证** = 代码结构成立，但结论依赖并发/运行时条件。

---

## P1

### 1. 需求变更记录先读后锁，并发下可能 500 或丢失来源变更

- **位置**：`server/src/modules/requirements/requirement-changes.service.ts:236`（`record()`），`requirement()` 见同文件 `:152`
- **现象**：`requirement()` 先用普通查询读出 `contentChangeRevision` / `currentSourceSnapshotId`，之后才执行 `SELECT ... FOR UPDATE`，并返回**加锁前**的行；`record()` 基于该旧值计算 `revision = contentChangeRevision + 1`，`seq` 也在锁后以一致性读获取。
- **影响**：两个成员同时修改同一需求（或同一需求的 PRD/交互稿）时，两个事务都读到相同 revision，串行提交后触发 `(requirement_id, revision)` 唯一键冲突返回 500；若 revision 恰好不同，后提交者的 `snapshotJson` / manifest 可能漏掉先提交者的来源变更，却仍成为 `currentSourceSnapshotId`，导致变更历史与变更提示少一次真实修改。
- **建议**：锁定后再读取需求行（`FOR UPDATE` 后重读并返回锁内数据），或用条件更新 `contentChangeRevision = version` 成功后基于新值写入；`seq` 使用锁内当前读或独立序列表。
- **置信度**：已确认（代码路径），并发结果需 MySQL 事务实测

### 2. AI 用例确认缺少版本校验，静默覆盖他人编辑

- **位置**：`server/src/modules/testing/testing-generation.service.ts:554`
- **现象**：确认 AI 建议时只读取目标用例的 `{ id, state }`，随后 `tx.testCases.update({ where: { id } })` 写入生成时冻结的草稿，并 `version: { increment: 1 }`；没有 `expectedCaseVersion`，也没有把 `beforeCase` 与实时行比对。生成 DTO 仍要求 update/retire 携带 `expectedCaseVersion`，但确认阶段未使用。
- **影响**：A 发起影响分析后，B 手工修改用例步骤并保存；A 再确认 AI 建议，B 的修改被旧草稿静默覆盖，且不返回 409 `VERSION_CONFLICT`。retire 同样可能停用他人刚恢复的用例。
- **建议**：确认时校验实时 `version`（条件更新 `updateMany` 或显式比较），冲突返回 409 并保留双方内容；同时对比 `beforeCase` 与实时内容。
- **置信度**：已确认

### 3. “确认不再提示”响应按错误 schema 解析，变更提示无法消除

- **位置**：`web/src/features/testing/api.ts:143`；服务端响应 `server/src/modules/requirements/requirement-changes.service.ts:487-500`；契约 `server/src/modules/testing/dto/testing-generation.dto.ts:29`
- **现象**：前端 `markTestCaseChangeRead` 用 `testCaseAiContextSchema` 校验响应，该 schema 要求 `hasCases` / `hasBusinessModules` / `capabilities`；而服务端 `markRead` 返回 `{ latestChangeRevision, currentSourceSnapshotId, changeNotice: { fromRevision, toRevision, changes } }`。接口声明的 `contentChangeReadResponse` 又写的是 `{ latestChangeRevision, changeNotice: { revision, changes } }`，三处形状不一致。
- **影响**：点击“确认不再提示”时服务端已成功写入已读位置，但前端解析失败抛 `INVALID_RESPONSE`，`onSuccess` 不执行，变更提示不消失；用户重复点击仍失败，形成死循环。
- **建议**：新增与 `contentChangeReadResponse` 一致的 schema 供前端解析；服务端 `changeNotice` 按契约输出 `revision`（或同步修改契约与生成类型），并补一条契约/回归测试。
- **置信度**：已确认

### 4. XMind / Excel 导出后再导入不闭环（未分类模块）

- **位置**：`server/src/modules/exports/exports.service.ts:145,171`；导入校验 `server/src/modules/testing/testing-import.service.ts:178-181`
- **现象**：导出时对没有业务模块的用例写 `moduleName: '未分类'`（XMind 分组标题、Excel 模块列）；导入则要求模块名与需求现有模块**完全一致**，找不到即报“业务模块必须与当前需求的业务模块名称完全一致”。
- **影响**：任何含“未分类”用例的导出文件都无法重新导入到原需求；用户会认为导入功能损坏，且错误只按行提示，未说明这是导出侧造成的。
- **建议**：导出侧对空模块留空并允许导入为空模块（或导入侧识别保留值 `未分类` 映射为 `businessModuleId: null`）；同时共享导入/导出的表头与标签映射，避免 “未分类”、状态/方式标签双向漂移。补一条 导出 → 导入 的往返测试。
- **置信度**：已确认

### 5. 超时配置三层不一致：nginx 15s / 前端 30s / 服务端约 125s

- **位置**：`deploy/nginx/nginx.conf:34-47`；`web/src/lib/api/client.ts:64-79`；服务端默认 `timeoutMs` `server/prisma/schema.prisma:931`（60000）；服务端流超时 `server/src/modules/ai/ai-stream-response.ts:18`（140000）
- **现象**：
  - nginx 仅为 `ai/connection-tests`、`breakdown-requests`、`weekly-report-requests`、`risk-advice-requests` 等配置 135s，最近新增的同步 AI 接口 `requirements/:id/test-case-generations`、`requirements/:id/test-case-impact-analyses`、`requirements/:id/business-modules/generate`、`ai/features/:feature/preview` 不在白名单，落到 `location /api/` 的 **15s**。
  - 前端普通请求统一 30s、SSE 120s；服务端同步 AI 允许 `provider.timeoutMs * 2 + 5s`（默认约 125s），SSE 上限 140s。
- **影响**：
  - 生产环境测试用例 AI 生成/影响分析超过 15s 即被 nginx 504，而服务端仍在执行并可能已产生模型费用；开发/直连环境则在 30s 被前端 abort。
  - SSE 在 120s 被前端取消，服务端仍视为存活；非持久流会被关闭处理标为取消，用户看到“超时”，而第二次模型尝试仍在服务端截止时间内。
- **建议**：按接口组统一长超时（或让长耗时 AI 接口立即返回 requestId 后轮询），三层超时保持“服务端 > 代理 > 客户端”的单调关系；新增 AI 接口时把路径加入 nginx 白名单或改为统一 location。
- **置信度**：已确认（nginx 路由与三层数值均来自代码）

### 6. 新建用例弹窗保留上次表单状态，可能重复创建用例

- **位置**：`web/src/features/testing/test-case-editor-dialog.tsx:119-126,169-173`；弹窗常驻挂载于 `web/src/features/testing/test-cases-page.tsx:459-467`
- **现象**：重置只在 `open && !form.formState.isDirty` 时发生；创建成功后只关闭弹窗，没有 `form.reset()`。弹窗始终挂载，RHF 的 dirty 状态在关闭后仍为 true，因此下一次“新建用例”不会按当前 props 重新初始化。
- **影响**：上一次的标题、步骤、关联需求与业务模块仍留在表单中；用户直接保存会再次提交旧内容，产生重复用例或模块/需求不匹配错误。带草稿关闭时还会反复弹出“放弃修改”确认。
- **建议**：成功后与关闭时统一 `form.reset(defaultValues(testCase))` 并清空幂等 key；或用 `key={testCase?.id ?? 'new'}` 强制重建表单。
- **置信度**：已确认

### 7. 新建需求默认模板的文档 JSON 被服务端拒绝，导致创建需求失败

- **位置**：`web/src/features/requirements/requirement-change-template.ts:33`；`web/src/components/business/markdown-read-document.ts:130`；服务端校验 `server/src/common/rich-text/rich-text.ts:52-66`；表单初始化 `web/src/features/requirements/requirement-create-dialog.tsx:88-97`
- **现象**：初始变更表用 `markdownReadDocument` 生成“只读视图”文档，表格单元格 attrs 为 `{ textAlign }`；服务端只允许 `tableCell` 的 `colspan / rowspan / colwidth / align`（TableKit 没有 `textAlign`），且属性校验是白名单。用后端编译产物实测：该文档 `richDocumentSchema.safeParse` 失败，去掉 `textAlign` 后通过。客户端 `documentsSchema` 只校验 `version` 和 `content` 为 unknown，不会剥离该属性，`bodyFrom` 会原样提交。
- **影响**：用户新建需求、只填标题/优先级而不编辑描述时，请求被 400 “Invalid or unsupported rich text document” 拒绝；只有先在编辑器里改动描述或验收标准（`onChange` 生成合法 TipTap JSON）才能创建成功。这与模板注释“服务端为非 Web 写入提供同样兜底”的预期不符。
- **建议**：初始模板只提交 Markdown，让服务端用同一 `MarkdownManager` 生成文档；或让编辑器先产出合法 TipTap JSON 再写入 `documents`。同时给客户端富文本 schema 补上节点/属性白名单，避免只读视图文档进入写路径。
- **置信度**：已确认（用 `server/dist` 的 `richDocumentSchema` 对相同表格结构做了正反用例验证；未在页面真实提交，避免向开发库写入数据）

### 8. 缺陷列表第二页起必然返回 400（游标绑定包含 cursor）

- **位置**：`server/src/modules/defects/defects.service.ts:315-322,372`；游标校验 `server/src/common/utils/cursor.ts:19`
- **现象**：`binding` 直接嵌入整个 `query`（含 `query.cursor`）。第一页生成游标时 binding 不含 cursor；第二页请求带上 cursor 后 binding 变成含 cursor 的对象，哈希不同，`decodeCursor` 抛出 `Invalid cursor for this query.`
- **影响**：缺陷列表的无限滚动、用例详情中的缺陷列表在加载第二页时必然 400，用户只能看到第一页；直接调用 API 的客户端同样受影响。任务、需求、用例列表均逐字段构造 binding 并排除 cursor，只有缺陷列表踩中。
- **建议**：按任务/需求列表的模式逐字段构造 binding，或显式从 query 中剔除 `cursor`；补一条两页翻页的接口测试。
- **置信度**：已确认（代码路径与哈希比较逻辑）

---

## P2

### 9. 用例抽屉 409 冲突后可能进入无法恢复状态

- **位置**：`web/src/features/testing/test-case-detail-sheet.tsx:171,270,514`
- **现象**：`setConflicted(true)` 覆盖编辑、执行状态、停用三类请求；但冲突审阅面板仅在 `draft` 存在时渲染（`:514`），执行状态变更没有草稿。
- **影响**：改执行状态遇到 409 后，`conflicted` 一直为 true；标题失焦保存被跳过（`:270`），也没有重新拉取入口，只能关闭重开抽屉。
- **建议**：409 时无论是否有草稿都提供“重新加载/对比”入口，或在成功分支重置 `conflicted`；执行状态冲突走专用提示。
- **置信度**：已确认

### 10. 表格“显示列”入口消失，旧偏好无法恢复

- **位置**：`web/src/components/common/data-table.tsx:89,295`
- **现象**：列设置下拉仅在 `showColumnSettings=true` 时渲染，默认 false，仓库内没有生产调用方传入 true；但 `readTablePreferences` 仍会读取并应用 localStorage 中隐藏的列。
- **影响**：升级前隐藏过列的用户，升级后看不到这些列，且没有任何 UI 可恢复；新的列可见性偏好也无法再设置。
- **建议**：要么在需要列设置的列表显式开启，要么在读取旧偏好时忽略不可见列的缓存并提供“重置列设置”入口。
- **置信度**：已确认

### 11. Markdown 链接允许 `//host`，服务端拒绝后整篇文档无法保存

- **位置**：`web/src/components/business/markdown-editor.tsx:402`；服务端 `server/src/common/rich-text/rich-text.ts:12`
- **现象**：前端校验正则 `^(https?://|mailto:|/|#)` 把 `//example.com` 当作站内路径放行；服务端 `safeLink` 用 `\/(?!\/)` 明确拒绝协议相对地址。
- **影响**：用户插入 `//host/path` 后，后续每次保存富文本都返回 400 “Invalid or unsupported rich text document”，且提示不指向具体链接，用户难以定位。
- **建议**：前端改为与后端一致的规则（拒绝 `//` 开头），或在服务端给出可定位的字段错误。
- **置信度**：已确认

### 12. 测试用例编号筛选每次按键都发请求

- **位置**：`web/src/features/testing/test-cases-page.tsx:335`
- **现象**：`onChange` 直接 `update('code', value)` 写 URL，`filters` 与 queryKey 随之变化，每输入一个字符触发一次 `useInfiniteQuery`；任务、需求、迭代列表均使用 `useUrlDraft` 本地草稿后再提交。
- **影响**：输入 8 位编号产生 8 次列表请求（含 count），虚拟表格与行模型反复重建，弱网下响应乱序还可能闪回旧结果。
- **建议**：复用 `useUrlDraft` 或加 250ms 防抖，回车/失焦提交；`columns` 用 `useMemo` 稳定引用。
- **置信度**：已确认

### 13. 需求状态规则在列表与详情不一致

- **位置**：`web/src/features/requirements/requirement-inline-edit-controls.tsx:80-85`、`use-requirement-inline-edit.ts:170`、`requirement-detail-page.tsx:97-115`
- **现象**：列表在需求未排入迭代时禁用“进入实现中”并给出提示；详情页仍提供该动作，依赖服务端返回 `REQUIREMENT_NOT_PLANNED` 再提示（`:205`）；同一套状态规则由三处各自实现。
- **影响**：同一需求在两个入口行为不同，用户会认为其中一处“坏了”；规则变更需要三处同步，容易漏改。
- **建议**：抽出单一 `requirementStatusActions(status, hasIteration)` 纯函数（或由服务端返回允许动作），列表、详情、hook 共用。
- **置信度**：已确认（是否为产品有意的渐进提示需确认）

### 14. AI 增量生成与确认不校验来源新鲜度

- **位置**：`server/src/modules/testing/testing-generation.service.ts:281`（增量生成）、`:421-447`（确认）、`:558`（写入快照）
- **现象**：增量生成直接使用影响分析冻结的 `sourceSnapshot.capture` 构造提示词，没有与需求当前 `contentChangeRevision` / PRD 版本比对；确认时也只校验冻结 capture，不比较 `requirement.currentSourceSnapshotId`。
- **影响**：分析完成后需求正文或 PRD 被修改，用户仍可基于旧快照生成并确认建议，用例的 `sourceSnapshotId` 指向旧快照，后续增量比较会漏掉真实变更。
- **建议**：生成与确认各加一次来源校验，不一致返回 `SOURCE_CHANGED` / `VERSION_CONFLICT`，由前端引导重新分析。
- **置信度**：已确认（未发现校验）；产品是否接受“冻结快照”语义需确认

### 15. 附件面板只返回 mount 引用，inline 附件完全不可见（需确认）

- **位置**：`server/src/modules/attachments/attachments.service.ts:402`；前端 `web/src/features/work-items/queries.ts:46`、`attachments-card.tsx:219,290-339`
- **现象**：服务端列表硬编码 `referenceType: 'mount'`，前端又在查询和卡片里各过滤一次；卡片仍保留 `inline` 徽标与“编辑正文可移除内嵌引用”分支，但这些分支已不可达。
- **影响**：通过正文编辑器上传/插入的图片与文件不出现在附件面板，用户无法在附件区查看、下载或确认引用；一旦正文引用被删，也没有面板线索可恢复。
- **建议**：明确产品预期。若 inline 引用应在面板展示，去掉服务端硬编码并删除客户端重复过滤；若有意隐藏，删除卡片中的死分支并在文档说明。
- **置信度**：待验证（代码行为已确认，是否为设计预期需产品确认）

### 16. AI 用例确认在事务内逐条查询，锁持有时间偏长

- **位置**：`server/src/modules/testing/testing-generation.service.ts:494-560`
- **现象**：每条选中建议都执行 `nextTestCaseCode`（INSERT..ON DUPLICATE + 计数 + 项目查询）、模块校验、责任人校验和单独 INSERT；确认上限 30 条时约 180 条串行语句，期间一直持有需求行锁。
- **影响**：满选确认可能耗时 1–2s，接近 Prisma 事务超时；同时阻塞同一需求的其它用例写操作。
- **建议**：项目编号前缀/Counter 只读一次并批量递增；模块与责任人集合一次性校验；用例用 `createMany` 插入。
- **置信度**：待验证（代码结构确认，耗时依赖环境）

### 17. 项目切换器逐页拉取全部项目

- **位置**：`web/src/features/projects/queries.ts:156`
- **现象**：项目选择器顺序读取项目列表的每一页（每页 100），在前端本地过滤名称/编码；其它远程选择器已使用服务端 `q` 参数分页。
- **影响**：项目较多的租户打开切换器会串行发出 N 个请求，首屏被全量扫描阻塞；任一页失败整个选择器报错，新建项目需重新全量扫描才能出现。
- **建议**：项目列表接口增加 `q` 并让 `RemoteSearchSelect` 服务端搜索；保留少量首屏缓存即可。
- **置信度**：已确认（影响随项目数增长）

### 18. Excel 导入把公式单元格读成空值

- **位置**：`server/src/modules/testing/testing-import-parser.ts:56`
- **现象**：`value()` 对 `Formula` 和 `SharedString` 类型的单元格直接返回 `''`，而 Excel 界面显示的是公式计算结果。
- **影响**：团队用公式生成模板内容（例如 `=A2`、`="1. "&B2` 拼接步骤）时，导入报“操作步骤与预期结果必须逐条对应”或缺少标题；错误不提示“不支持公式”，用户只能看到完整表格被拒绝。
- **建议**：公式单元格读取 `cell.result`（或 `cell.text`），共享字符串读取 `cell.text`；确实不支持的类型在解析阶段给出明确提示。
- **置信度**：已确认（代码路径），实际影响取决于用户文件

### 19. 新建需求的初始变更表可能使用错误时区

- **位置**：`web/src/features/requirements/requirement-create-dialog.tsx:91`
- **现象**：初始描述模板在 `settingsQuery` 尚未返回时以 `'Asia/Shanghai'` 兜底生成，并用 `templateInitialized.current` 阻止后续重建；`settingsQuery` 未在应用壳预取。
- **影响**：非 `Asia/Shanghai` 租户、且本次会话尚未打开过设置页时，新建需求写入的变更表时间戳偏差 8–16 小时，并随需求内容持久化。
- **建议**：等待 settings 加载完成后再初始化模板，或在加载期间不写入模板；兜底时区与其它页面保持一致，避免客户端各自假设。
- **置信度**：已确认（代码路径），偏移量取决于租户时区

### 20. 项目概览在任务/需求/迭代写入后不会失效

- **位置**：`web/src/features/projects/queries.ts:34-96`（overview 查询键），`web/src/features/tasks/queries.ts:77-109`、`web/src/features/requirements/queries.ts:76-95`、`web/src/features/iterations/queries.ts`（失效范围）
- **现象**：概览缓存位于 `[...projectScope, 'overview', ...]`，但任务、需求、迭代写入后的失效只覆盖 workbench、dashboard、risks、time、tasks 等前缀，没有 `overview`；概览页本身 `refetchOnWindowFocus: false`。
- **影响**：在概览页里打开任务抽屉把阻塞任务完成，关闭后行与阻塞计数仍显示旧值，必须手动点“刷新”；从其它页面返回时，只要缓存未过期也会看到旧统计。
- **建议**：把 `overview` 前缀加入各业务 scope 的统一失效列表，或让 `refreshTaskDerivedViews` 一并失效项目统计查询。
- **置信度**：已确认

### 21. 附件预览一次失败后整页不可恢复

- **位置**：`web/src/features/work-items/attachment-media.tsx:10-28`
- **现象**：`pending.delete(key)` 只在成功分支执行；请求失败后 rejected promise 永久留在 `pending`，后续 `remember()` 持续返回同一个失败结果。预览组件 `retry: false`，也没有重试入口。
- **影响**：短暂断网或一次 5xx 后，该图片/视频缩略图在当前页面生命周期内都无法加载，必须刷新整页；重新打开预览也只是复现同一失败。
- **建议**：在 `finally` 中清理 `pending`，失败不写入缓存；提供手动重试。
- **置信度**：已确认

### 22. nginx 启动时缓存上游容器 IP，单独重建后端可能全站 502

- **位置**：`deploy/nginx/nginx.conf:14-18`；部署流程见 `deploy/README.md:12`
- **现象**：`upstream` 直接写 `server1:3000` / `server2:3000`，只在 nginx 启动时解析一次，配置中没有 `resolver` / `resolve`。`docker compose up --build -d` 在仅后端镜像变化时会重建两个 server 容器，但 nginx 容器通常不会随之重建。
- **影响**：Docker 重新分配容器 IP 后，nginx 仍向旧地址转发，所有 `/api` 请求 502，直到手动重启或重载 nginx；“只发后端”的常规发布因此可能变成全站不可用。
- **建议**：nginx 1.28 支持 `resolver 127.0.0.11 valid=10s;` 配合 `server server1:3000 resolve;`；或在发布脚本中始终重建/重载 nginx。
- **置信度**：待验证（机制已确认，IP 是否变化取决于 Docker）

### 23. 独立运行 web 镜像会因缺少 api-proxy.inc 启动失败

- **位置**：`deploy/Dockerfile.web:9-14`；`deploy/nginx/nginx.conf:35,41,45`；Compose 挂载见 `deploy/compose.yaml:85`
- **现象**：镜像只复制 `nginx.conf`、预览模板和入口脚本，没有复制 `api-proxy.inc`；Compose 通过 bind mount 提供该文件，掩盖了镜像本身的缺失。
- **影响**：直接 `docker run` 或在其它编排中使用该镜像，nginx 启动即报 `open() "/etc/nginx/snippets/api-proxy.inc" failed`，服务不可用。
- **建议**：在 Dockerfile 中 `COPY deploy/nginx/api-proxy.inc /etc/nginx/snippets/api-proxy.inc`；Compose 挂载可保留用于本地覆盖。
- **置信度**：已确认

### 24. `/tmp` tmpfs 64MiB 小于允许的并发上传暂存

- **位置**：`deploy/compose.yaml:22-23`；`server/src/modules/attachments/attachments.service.ts:239,106`；`server/src/modules/attachments/attachment-limits.ts:1`
- **现象**：上传先写入 `mkdtemp(tmpdir())`，单文件上限 20MiB，允许每租户 4 个、总计 8 个并发上传。
- **影响**：同一副本上 4 个 20MiB 上传约需 80MiB，超过 64MiB tmpfs，写入失败并被映射为 503 `STORAGE_UNAVAILABLE`；应用允许的并发状态无法被实际服务。
- **建议**：把 tmpfs 提升到至少 160m（8×20MiB 加余量），或将暂存目录移到带配额与清理机制的可写卷。
- **置信度**：已确认（算术），实际触发取决于并发

### 25. 业务模块 AI 生成每次点击都换幂等键，结果未知时会重复调用

- **位置**：`web/src/features/requirements/business-modules-panel.tsx:139-153`
- **现象**：每次点击“AI 生成”都调用 `crypto.randomUUID()`；失败（含前端 30s 超时、网络中断、5xx）后只 `setError`，没有保存请求 key/body 供重放。
- **影响**：如果服务端已提交结果但前端没收到，用户再点一次会开启新的模型请求，消耗额度并丢弃第一次结果；两个请求都成功时，用户应用的是最后一次响应。
- **建议**：参照用例 AI 弹窗与任务技术方案面板，保存 `attempt { key, body }`，结果未知时提示“重试原请求”，成功后清空；或把开始接口改为返回 requestId 后轮询。
- **置信度**：已确认

### 26. 带业务模块的需求无法删除（外键 RESTRICT 未处理）

- **位置**：`server/src/modules/work-items/work-item-commands.service.ts:696-720`；外键 `server/prisma/migrations/20261113090000_requirement_business_modules/migration.sql:15`
- **现象**：删除需求时清理 resources、snapshots、conversations、reads、changes、buffers，但没有删除 `requirement_business_modules`；该外键是 `ON DELETE RESTRICT`。
- **影响**：需求只要包含业务模块（即使没有任何用例）删除就会触发 P2003，返回通用完整性错误；业务模块是最近新增能力，正常使用路径很容易触发。
- **建议**：删除事务内先删除业务模块（或按数据保留策略改为 CASCADE），并补一条“有模块、无用例”的删除测试。
- **置信度**：已确认（调用链与迁移定义）

### 27. 导出忽略列表查询支持的部分筛选条件

- **位置**：`server/src/modules/exports/exports.service.ts:68-69`（需求/任务 `fields`）、`:193-217`（缺陷 where）
- **现象**：需求列表支持 `q`，导出 SQL 未包含；缺陷列表支持 `sourceTestCaseId`，导出 where 未包含。
- **影响**：用户按关键词或来源用例筛选后导出，工作簿会包含不在当前列表中的行，与“导出当前筛选结果”的预期不符。
- **建议**：把 `q` 与 `sourceTestCaseId` 纳入导出条件，并补一条“导出行数 = 列表 total”的测试。
- **置信度**：已确认

### 28. 缺陷更新可绕过来源用例与需求的归属校验

- **位置**：`server/src/modules/defects/defects.service.ts:575-581`；创建校验见 `:413-418`
- **现象**：创建缺陷时校验 `sourceTestCaseId` 所属需求与 `requirementId` 一致；PATCH 更新 `requirementId` 时没有重新校验来源用例，也没有禁止在存在 `sourceTestCaseId` 时切换需求。
- **影响**：从需求 R1 的用例创建缺陷后，PATCH 到 R2（或置空）会成功，缺陷显示为 R2 但来源用例仍属 R1，统计、导出与追溯关系不一致。
- **建议**：更新 `requirementId` 时重新校验来源用例归属，或在存在 `sourceTestCaseId` 时禁止修改需求。
- **置信度**：已确认

---

## P3

### 29. 缺陷状态文案三处重复

- `web/src/features/workbench/workbench-defects.tsx:14`
- `web/src/features/defects/defect-list-page.tsx:51`
- `web/src/features/defects/defect-detail-page.tsx:32`

三份 `Record<DefectStatus, string>` 内容一致。改名或新增状态时需同步三处，TypeScript 只能发现缺失键，发现不了文案漂移。建议从 `defects/schemas.ts` 或独立 labels 模块导出单份映射。

### 30. 需求/任务列表缓存同步逐行重复

- `web/src/features/requirements/requirement-list-cache.ts:41`
- `web/src/features/tasks/task-list-cache.ts:44`

`syncRequirementListWrite` 与 `syncTaskListWrite` 除名称、key、筛选字段外几乎逐行相同（连 `page.total` 的本地加减也相同）。分页/计数逻辑修正只会落到一边。建议参数化 scope/keyBuilder/matcher 后共用；同时考虑 `total` 以服务端重查为准，避免客户端推算。

### 31. `projectDashboardQuery` 已无生产调用

- `web/src/features/projects/queries.ts:175`

仅 `api.test.ts` 引用，页面已改用四个模块查询；旧的整页 dashboard 查询与 `projectKeys.dashboard` 仍导出，测试保持其“绿”，容易被误接回。建议删除或迁到仅测试使用的路径。

### 32. testing 跨 feature 深引内部模块

- `web/src/features/testing/test-case-ai-dialog.tsx:21,22,24`
- `web/src/features/testing/test-case-detail-sheet.tsx:31,32`
- `web/src/features/testing/test-case-module-select.tsx:7`、`test-case-assignee-select.tsx:7`

与 `web/docs/development.md` “跨 feature 只用公共出口”的约定不符；`CreateDefectDialog`、`RequirementDetail`、`settingsQuery` 等已有公共导出。建议统一从各 feature 的 `index.ts` 导入，内部文件不再成为隐式契约。

### 33. developer REST 保存技术方案未复用租户身份守卫

- `server/src/modules/developer-access/developer-rest.controller.ts:407,424`

`plan()` 通过 `read()` 在缺少 `actor.tenantId` 时返回 401；`savePlan()` 直接传 `actor.tenantId ?? ''`，错误会退化为下游 403/404。当前 `access.project` 会拒绝空租户，不构成绕过，但语义不一致。建议与 `read()` 使用同一守卫。

### 34. 通用附件解除接口不接受 defect 类型

- **位置**：`server/src/modules/attachments/attachments.service.ts:792-794`；上传/列表类型见 `server/src/modules/attachments/dto/attachments.dto.ts:5-12`
- **现象**：`unlink` 把 `ref.documentType` 收窄为 `z.enum(['requirement','task','iteration','comment'])`，但上传、列表、`documentTables` 和 OpenAPI 均支持 `defect`。
- **影响**：对缺陷附件调用统一解除接口会因枚举校验失败返回参数错误，而不是按缺陷权限处理；当前 Web 端缺陷页未使用该接口，属于潜在契约缺口，SpecFlow/第三方调用方可能踩到。
- **建议**：纳入 `defect` 并复用缺陷的 `canWrite` 策略（manage / reporter / assignee），或明确禁止该类型并同步 OpenAPI 与文档。
- **置信度**：已确认（代码），当前无 UI 触发

### 35. 写请求不经过 401 刷新流程

- **位置**：`web/src/lib/api/client.ts:188-209`（`writeApi` / `writeNoContentApi`）、`:352-378`（仅 `readApi` 有刷新重试）
- **现象**：401 的刷新与过期处理只实现在 `readApi`；写请求、直接调用 `apiClient` 的 PATCH/POST（如缺陷、需求、通知）以及 blob 下载都不触发刷新。访问令牌只有 15 分钟。
- **影响**：令牌过期后，用户点击保存/导出会持续返回 401；只有等到某个读请求成功刷新令牌后才恢复，期间没有自动刷新或登出提示。60 秒的未读轮询通常会掩盖，但后台标签页或轮询失败时用户会直接撞上。
- **建议**：把 401 刷新下沉到统一 fetch 层，或让写请求复用 `readApi` 的刷新分支。
- **置信度**：待验证（取决于令牌过期与读轮询状态）

### 36. 标记已读失败会阻挡通知跳转

- **位置**：`web/src/features/notifications/notification-row.tsx:118-141`；`web/src/features/notifications/notification-list-page.tsx:78-86`
- **现象**：未读通知点击时 `preventDefault`，等待 `onOpen` 返回 true 才导航；标记已读失败时返回 false。
- **影响**：一次 mark-read 失败后，点击通知没有任何反应（只有页面级错误），用户无法从通知列表进入对应的任务/需求；Ctrl/中键仍可绕过。
- **建议**：导航不依赖标记已读成功，失败时提示但继续跳转。
- **置信度**：已确认（是否符合“先读后跳”的产品预期需确认）

### 37. 预览来源使用非 443 端口时 Host 校验失败

- **位置**：`deploy/nginx/api-proxy.inc:3`；`server/src/modules/requirements/requirement-preview.controller.ts:48-53`；`deploy/nginx/40-krflow-config.sh:7`
- **现象**：nginx 使用 `proxy_set_header Host $host`，会去掉请求端口；服务端用 `new URL(origin).host`（含端口）比较 Host。部署脚本明确接受带端口的预览来源。
- **影响**：`HTTPS_PORT=8443` 且 `REQUIREMENT_PREVIEW_ORIGIN=https://preview.example.net:8443` 时，所有预览渲染请求返回 403；默认 443 不受影响。
- **建议**：改用 `$http_host` 保留端口，或在服务端比较时忽略默认端口 / 显式允许配置的端口。
- **置信度**：已确认（条件触发）

### 38. 通知偏好缺少“需求内容变更”开关

- **位置**：`web/src/features/notifications/notification-preferences-dialog.tsx:20-37`；偏好 schema `web/src/features/notifications/schemas.ts:63`；服务端 `server/src/modules/notifications/dto/notification-reads.dto.ts:45`
- **现象**：服务端偏好、通知类型、前端 `format.ts` 文案均已包含 `requirement_content_changed`，但偏好弹窗的 `fields` 固定为 8 项，没有该键。
- **影响**：用户无法关闭“需求内容变更”通知；保存其它开关时该旧值被原样回传，通知持续开启。
- **建议**：在 `fields` 中补充该键，并加一条“偏好 schema 的每个键都有 UI 开关”的测试，避免新增类型时再次遗漏。
- **置信度**：已确认

---

## 已核验、未发现问题的项

以下项经过实际检查，避免误报：

- **契约快照**：`server openapi:check`、`web api:check` 退出码均为 0，前后端生成类型与快照一致。
- **文档版本**：README 声明的 React 19 / Vite 8 / NestJS 12 / TypeScript 6 / Prisma 6 / Zod 4 与两个 `package.json` 一致。
- **已退役入口**：`GET /api/mcp` 实测返回 410，符合分发文档。
- **密钥与忽略规则**：`.env*`、`.specflow/`、`.aiflow.json` 均在 `.gitignore`；跟踪文件中只有 `.env.example`，未发现真实凭据。
- **代码卫生**：`server/src` 与 `web/src` 无 TODO/FIXME；`any` / `ts-ignore` 仅 1 处；153 个测试文件存在，但仓库没有 CI workflow（工程保障缺口，不是代码缺陷）。
- **部署基础配置**：Compose 变量插值与 AI/七牛 overlay 合并（`docker compose config` 验证）、包脚本、锁文件 importer 版本、`.env` 占位符、`TRUST_PROXY_CIDRS`、TLS 1.2/1.3、上传上限 21m（业务单文件 20MB）、SSE `proxy_buffering off`、安全响应头、只读根文件系统与健康检查均检查过；长超时白名单问题见 P1-5，其余部署问题见 P2-22 ~ P2-24、P3-37。
- **服务端数据与并发基础**：raw SQL 均使用 `Prisma.Sql` / 参数化模板，未发现字符串拼接或 LIKE 通配注入；Excel 单元格按字符串写入，未发现公式注入路径；容量/完成率等除法均有零值保护；后台任务使用 `SKIP LOCKED` 与 run-token CAS，AI 恢复使用行锁/CAS，未发现重复执行路径；审核到的 raw SQL 字段均存在于 schema 与迁移中。
- **授权与租户隔离**：身份/会话（JWT 签发与实时用户状态、refresh 轮换、CSRF/Origin、开发者 PAT）、`AccessService` 的租户/项目绑定与归档写保护、项目管理、附件内容访问、评论/通知来源校验、SpecFlow REST 的逐请求重验，经专项复核未发现明确的越权或跨租户读写。
- **排除的误报**：
  - `create-defect-dialog.tsx:228` 的 `typeof cause.code === 'number'` 是**正确**的：服务端业务错误码为数字，字符串只用于网络/解析错误。
  - `insights.service.ts` dashboard 的 `task_summary` 已带 `taskScope(query)`，未发现“实际工时已筛选、估算未筛选”的混算。
  - `ai.service.ts` 的 `validPreview` 是**有意**的只读预检（注释已说明），提交路径仍走完整 `valid()`，不属于漏校验。
  - 幂等请求头 `Idempotency-Key` / `idempotency-key` 会被 `Headers.set` 合并，不构成重复头问题。
  - XMind ZIP 重写、流式进度发布、附件图片缓存 key 等经检查未发现缺陷。

---

## 建议修复顺序

1. **P1-1 ~ P1-8**：并发一致性、AI 确认覆盖、变更提示契约、导入导出闭环、三层超时、用例弹窗状态、新建需求模板被拒、缺陷列表翻页。这些直接影响数据正确性或功能可用性。
2. **P2-9 ~ P2-13**：冲突恢复、列设置、链接校验、筛选性能、需求状态一致性。
3. **P2-14 ~ P2-28**：来源新鲜度、性能、导入细节、概览失效、附件缓存、部署加固、业务模块幂等、需求删除与导出/更新一致性，结合产品语义确认后处理。
4. **P3-29 ~ P3-38**：随相关模块改动顺手清理，不单独排期。

建议补充的回归用例：

- 两条并发写同一需求，断言 revision/seq 不冲突且快照包含两次变更；
- AI 确认时目标用例已被他人修改，断言 409 且不覆盖；
- 标记“不再提示”后响应可解析、提示消失（契约层测试）；
- 含“未分类”用例的 XMind/Excel 导出 → 导入往返；
- 慢模型（>30s）下连接测试与用例生成的超时表现；
- 创建用例后再次打开“新建用例”，断言表单为空且不会重复提交旧内容；
- 在项目概览内完成一个任务，断言概览行与统计立即更新；
- 新建需求只填标题、不编辑描述，断言创建成功且默认变更表可见（覆盖 P1-7）；
- 通知偏好 schema 的每个键都能在弹窗中找到对应开关；
- 缺陷列表带第一页游标请求第二页，断言 200 且不重复（覆盖 P1-8）；
- 含业务模块的需求可以删除，且导出结果与列表筛选总数一致。

## 限制

- 本次以静态审查和关键路径复核为主，未运行测试套件、前端生产构建或并发压测；并发与超时类结论需在专用 MySQL 与真实/桩模型下复现确认。后端构建与前后端契约检查已通过。
- 审查覆盖 `server/src` 与 `web/src` 全量目录，但不是逐行审计；部署配置（`deploy/`）已做一致性检查，未做真实环境部署验收。
- “待验证”项表示代码行为已确认，但是否属于产品预期需与需求方确认。
