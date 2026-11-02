# 前端功能闭环审查报告

> 历史静态快照：下文接口数量与问题结论反映当时审查输入，不作为当前未修复清单。当前源码、交付状态与验证边界以 [交付入口](changes/delivery-status-sync.md)、[进度](progress.json) 和 Git 为准；本次集中提交未重新审查下列全部发现。

审查日期：2026-11-02
范围：`web/src` 全部业务页面、动作入口、请求层与查询缓存；对照 `server/src` 控制器/服务规则与 `openapi` 契约。
性质：**只读静态审查，未修改任何代码，未启动服务或数据库**。文中状态均为代码级判定，不代表真实环境已验证。

## 一、方法与总体结论

- 契约一致性：`web/openapi.json` 与 `server/openapi.json` 均为 **116 paths / 146 operations**，逐项完全一致，无前端调用不存在接口的情况。
- 前端实际发起：**116 个 METHOD+路径**（另 6 个认证/预览接口在 `lib/auth` 与预览表单中直连），业务路由 26 条（含 8 个项目页签）。
- 总体判断：**主干业务（登录、组织、项目、需求、任务、工时、通知、搜索）基本闭环**，但存在 **1 个阻断级缺陷（迭代生命周期）**、**7 个高优先级缺陷**，以及一批权限门控与边界处理缺口。当前状态不适合判定为"所有功能点均正常闭环"。

## 二、阻断级问题（P0）

### P0-1 迭代"开始 / 完成 / 重开"服务端成功、前端必然报错

- 前端解析：`features/iterations/api.ts:127-145`（start）、`146-168`（close）、`169-187`（reopen），分别以 `iterationDetailSchema` / `iterationClosedSchema` 严格解析。
- 前端 schema：`features/iterations/schemas.ts:74-85`，`summary` 为 **必填**（`.nullable()`，不是 `.optional()`）。
- 服务端返回：`iterations.service.ts:86-106` 的 `view()` **不写 `summary`**；`responseInTransaction`（`:223-232`）直接返回 `view()`；只有 `get()`（`:233-252`）额外补 `summary`。`iteration-execution.service.ts:139`（start/reopen）与 `:273-282`（close）走的都是 `responseInTransaction`。
- 契约层面：`dto/iterations.dto.ts:44-45` 将 `summary` 声明为 `nullable().optional()`，因此生成的 TS 类型不会报错，前端写成"必填"仍能通过 `satisfies` 校验。

**影响**：三个动作在数据库已提交后，`expectApi` 抛 `INVALID_RESPONSE`（"服务器返回了无法识别的数据"）；`run()` 捕获后跳过 `invalidateIterationScope`，页面仍显示旧状态。用户重试时携带旧 `version`，得到 409。关闭迭代还会留下快照与已移出的需求/任务，但界面提示"完成迭代未完成"。

**为何未被测试发现**：`iteration-fixtures.test-support.ts:57` 的详情夹具带 `summary`，与真实 start/close 响应不一致。

**判定**：P0，建议优先用真实接口做一次 start→close→reopen 复核。这是本次审查中唯一"核心功能实际生效但前端判定失败"的问题。

## 三、高优先级问题（P1）

### P1-1 附件上传后无法删除（唯一删除入口恒 409）

- 上传即挂载：`work-items/attachments-card.tsx:70-83` 调 `onAttach([...existing, id])`，服务端建立 `mount` 引用。
- 删除：`attachments-card.tsx:148-164` 直接调 `DELETE /attachments/{id}`；`attachments.service.ts:461-471` 若存在任意引用即抛 409 `ATTACHMENT_IN_USE`。
- 契约中存在 `DELETE /attachment-references/{id}`，前端从未调用；界面也没有"取消挂载"控件（`onAttach` 只增不减）。

**影响**：所有通过该卡片上传的附件都无法删除，只能通过删除整个任务/需求间接清理。按钮与提示文案（"请先移除引用"）指向一个不存在的操作。

### P1-2 评论删除按钮的权限条件写错

- 前端：`work-items/comments-card.tsx:138-139` 的条件是 `作者本人 || 附件数 > 0`。
- 服务端：`comments.service.ts:460-464` 允许 **作者或 owner/admin/项目负责人**。

**影响**：管理员/项目负责人看不到他人评论的删除入口；非作者且评论带附件的普通成员反而看到按钮，点击必 403。条件中的"附件数"与删除权限无关，疑为字段误用。

### P1-3 周报生成失败后无法重试；15s 超时短于模型时限

- 幂等键只在成功或改日期时清空：`reports/weekly-report-generate-dialog.tsx:48,56-59,88,94-100`。失败/`invalid` 分支保留旧 key。
- 服务端对同 key 的旧请求直接 `commandResult` 抛错：`ai-weekly-reports.service.ts:36-46,58-83`。因此重试必然复现同一失败，直到改日期或重开对话框。
- 客户端默认 POST 超时 15s（`lib/api/client.ts:70-81`，仅分析/拆解例外），而周报在请求内同步等模型（`ai-weekly-reports.service.ts:99-144`），提供商超时上限 60s（`ai/dto/ai.dto.ts:42`）。

**影响**：生成超过 15s 时前端显示"网络结果尚未确定"，服务端仍会完成并写入；刷新页面后 key 丢失，同区间可重复生成（服务端无同区间唯一约束）。风险建议与连接测试同样受 15s 限制（`risk-advice-button.tsx:54-65`、`ai-providers-panel.tsx` 连接测试）。

### P1-4 AI 功能开关会把内置模板固化为自定义模板

- `ai/ai-features-panel.tsx:76` 用 `promptEdit ?? detail.effectiveTemplate` 作为当前值；开关、提供商、模型、温度、token 的保存都携带 `promptTemplate: prompt || null`（`:98-105,116-124,151-161,175-182,200-207`）。
- 服务端以 `promptTemplate !== null` 判 `isCustom`（`ai-settings.service.ts:63,426-430`）。

**影响**：只要动过任意一个开关，内置模板文本就被当作自定义模板落库，`isCustom` 永久为真；后续内置模板升级不再生效；"恢复默认"（`:266-274`）只是把同一段文本填回编辑器，保存后仍是自定义。

### P1-5 改密成功后丢弃服务端签发的新令牌

- 前端：`account/api.ts:9-15` 用 `expectApi` 校验后**丢弃返回值**，函数返回 `void`。
- 服务端：`auth.service.ts:379-411` 递增 `tokenVersion` 并吊销全部刷新令牌，同时签发新 access token 与新刷新 cookie（`auth.controller.ts:141-152`）。
- 文案：`change-password-dialog.tsx:53-60,95` 声称"下一次请求自动续期"。

**影响**：旧的 access token 立即失效。GET 会由 `readApi` 自动刷新并重放一次，但**写请求不会**（`client.ts:172-187`），改密后紧接的保存/提交会收到 401，且不会触发登出。文案与实现不一致。

### P1-6 需求创建后无法改派负责人

- `requirements/api.ts:115-134` 已实现 `updateRequirementFields({assigneeId})`，但全仓无调用点（仅定义）。
- 详情页属性卡只提供优先级、状态、迭代、估算/日期等（`requirement-detail-page.tsx:422-557`），无负责人字段；负责人只在创建对话框（`requirement-create-dialog.tsx:160-176`）可选。

**影响**：需求负责人一旦设定无法修改，也不会随人员变动调整；列表的"按负责人筛选"与详情数据长期不一致。

### P1-7 CSV 导出与当前列表筛选脱节

- 前端：`tasks/task-list-page.tsx:153-158`、`requirements/requirement-list-page.tsx:162-167` 只传 `tenantId/projectId/kind/label`；`exports/api.ts:17-38` 无 query 参数。
- 服务端：`exports.controller.ts` 的三个入口均接收 `taskExportQuery` / `requirementExportQuery` / `timeExportQuery`。

**影响**：用户按"阻塞/某人/某迭代"筛选后导出，得到的是全项目数据，且文件名固定，无法区分。此项与交付记录中的"已知遗留"一致，属确认未闭环。

### P1-8 权限门控系统性缺失（前端几乎无"能否操作"上下文）

- 全仓仅 `settings-members-panel.tsx:180-182`、`ai-settings-page.tsx:25` 使用角色判断；项目/需求/任务/迭代页面没有任何 `canManage`。
- 迭代：列表页"新建迭代"（`iteration-list-page.tsx:136`）与详情页编辑/开始/完成/重开/删除（`iteration-detail-page.tsx:293-361`）对所有成员可见；服务端统一要求 `manage`（`iterations.service.ts:264,321,382`；`iteration-execution.service.ts:100-105,176-181`）。
- 删除：任务/需求删除按钮只判断 `archived` 与 `hasCloseSnapshot`（`task-detail-page.tsx:357-369`、`requirement-detail-page.tsx:299-313`），服务端还要求"创建人/负责人/owner/admin"（`work-item-commands.service.ts:524-529`），任务还禁止有工时（`:546-554`）。
- 项目"设置"页签对所有成员可见（`project-workspace-layout.tsx:85-100`），靠页面 403 兜底。

**影响**：普通成员可点击大量必然 403/409 的按钮，错误提示多为服务端原文；同时"归档项目"的写保护只在部分组件生效（见 P2-2），行为不一致。

## 四、中优先级问题（P2）

1. **状态下拉完成需求不处理确认码**：详情页"完成"按钮处理 `CONFIRMATION_REQUIRED` 并弹窗（`requirement-detail-page.tsx:153-167,611-628`），但状态下拉选 done 直接提交、只显示错误（`:462-481`）。服务端零任务也会返回该码（`work-item-commands.service.ts:199-206`），弹窗文案"仍有未完成的关联任务"在零任务时不成立。
2. **归档/完成态写保护不一致**：任务附件卡传了 `disabled={archived}`（`task-detail-page.tsx:455`），需求与迭代附件卡未传（`requirement-detail-page.tsx:399-414`、`iteration-detail-page.tsx:466-475`）；评论卡无禁用；三个创建对话框均不判断归档（`grep archived` 无命中），上传/评论/新建会被服务端 409 拒绝。
3. **审计缺 actor 筛选**：后端支持 `actorId`（`audit/dto/audit.dto.ts:10`），前端只有动作与时间（`audit/audit-panel.tsx:16,63-96`）；审计也没有 CSV 导出。
4. **通知"不可用"条目无法单条已读**：`notification-row.tsx:68` 无目标时渲染为 `div`，不触发 `onOpen`；`notification-list-page.tsx:56-59` 的 `markRead` 无 `onError`，失败静默；未读数 60s 轮询（`queries.ts:26-33`）。
5. **项目负责人（非组织管理员）无法添加项目成员**：添加对话框取组织成员目录（`project-settings-members.tsx:74`，服务端要求组织 `manage`，`workspace.service.ts:403`），而后端添加项目成员只要求项目 `manage`（`projects.service.ts:412`）。前端只能显示 403 提示。
6. **管理员可停用/移除自己**：前端 `settings-members-panel.tsx:124-164` 未排除自身；服务端 `workspace.service.ts:465-482` 也只拦 owner。管理员可把自己移出组织并立即失去管理权限。
7. **`used` 状态邀请仍显示"重新生成"**：`settings-invitations-panel.tsx:117-137`，服务端对已使用邀请返回 409 `ALREADY_MEMBER`（`workspace.service.ts:349-358`），错误文案为英文原文。
8. **项目列表 offset 越界无返回路径**：越界时渲染"还没有加入任何项目"空态且无上一页按钮（`project-list-page.tsx:130,168-175`）。
9. **搜索关键词无长度上限**：输入框无 `maxLength`（`search-page.tsx:66`、`search-command.tsx:70`），服务端限制 100 字符（`workbench-search.dto.ts:12`），超长直接 400。
10. **历史记录固定 20 条**：任务历史（`tasks/api.ts:266`）、迭代关闭历史（`iterations/api.ts:212`）均无"加载更多"，后端支持分页。
11. **项目基本信息版本号陈旧**：`project-settings-page.tsx:50` 用 `useRef(project.version)` 且只在保存/手动重载时更新；归档→恢复或负责人转让会推进版本，下一次保存必 409（有"加载最新内容"兜底）。
12. **负责人转让后项目列表不刷新**：`project-settings-members.tsx:325` 只失效 `projectScope`，`projectsScope` 未失效，列表/切换器仍显示旧负责人。

## 五、低优先级与体验问题（P3）

- 工作台只读详情抽屉没有"进入完整详情"入口（`workbench/work-item-sheet.tsx:123-125`）；需求与最近动态无"查看全部"。
- 工时任务选择器按输入值直接进 queryKey，逐字符请求、无防抖（`timesheets/time-task-picker.tsx:37-48`）；工时模型只有 `workDate + hours`，无法表达跨零点班次。
- 后端工时单条上限取 `min(maximum, 99.99)`（`timesheets.service.ts:320,453`），前端用配置原值提示，配置 >99.99 时提示不一致。
- 通知点击评论只落到项目页，无法定位评论（`notifications/format.ts:25-31`）。
- 邀请页把 token 放进 `next` 的 query 参数（`invitation-accept-page.tsx:64-66`），与"只走 hash、不进日志"的注释（`:29`）自相矛盾；`session.status === 'initializing'` 时会短暂显示"请登录/注册"（`:113`）。
- 移交/关闭类操作成功后缺少跨域失效：关闭迭代不失效任务与需求缓存（`iterations/queries.ts:109-127`），任务写不失效迭代统计与工时汇总（`tasks/queries.ts:46-63`）。多数页面 `staleTime` 为 0 或 `gcTime` 为 0，影响时间有限。
- 项目概览为纯展示，无下钻链接（`project-overview-dashboard.tsx` 只有刷新按钮）。

## 六、后端能力存在但前端未接入

| 能力 | 契约 | 现状 |
| --- | --- | --- |
| AI 提示词试运行 | `POST /ai/features/{feature}/preview` | 仅类型存在，前端无封装/入口（交付记录已列为缺口） |
| 周报按 key 恢复 | `GET /weekly-report-requests/by-key/{key}` | 未使用，刷新后无法恢复生成结果 |
| 评论编辑 | `PATCH /comments/{id}` | 前端无 API 封装与入口 |
| 解除附件引用 | `DELETE /attachment-references/{id}` | 未使用，导致 P1-1 |
| 分析请求级状态 | `GET .../requests/{rid}` | `resource-api.ts:187-201` 定义后无调用 |
| 审计按操作者筛选 | `actorId` 查询参数 | 无输入项 |
| 任务"未分配"筛选 | `unassigned` | API 层支持（`tasks/api.ts:16,29`），无控件 |
| 连接测试候选配置 | `candidateBaseUrl/candidateApiKey` | 未使用，只能测已保存配置 |
| 迭代燃尽指定关闭段 | `closeSeq` | 未使用，只能看当前执行段 |

另外，评论 `@提及`、评论附件在前端硬编码为空数组（`work-items/api.ts:51-57`），输入框也注明"后续版本开放"（`comments-card.tsx:96`），属明确未实现而非缺陷。

## 七、已确认闭环的关键链路

- 认证：登录、注册、刷新、切换组织、退出、403 全局处理、改密/重置页参数与 CSRF；会话作用域切换时会中止旧请求（`lib/api/client.ts:160-194`）。
- 组织：成员角色/停用/恢复/移除、邀请创建/撤销/重发、负责人转让、组织设置阈值转换与版本冲突处理。
- 需求：列表筛选/游标分页、状态机与后端 `unfinishedRequirements` 一致、取消/重开/移迭代、资料目录树、MD 阅读、HTML 隔离预览（一次性票据 + `sandbox="allow-scripts"` + `default-src 'none'`）、删除/替换/下载。
- 任务：筛选透传、游标分页、状态动作与后端 `executing` 集合一致、阻塞原因必填、取消/重开、估算/截止版本化保存、工时卡。
- 工时：增删改 + 幂等 + 版本、周视图、七日概览、项目汇总与偏差、权限判定与后端一致、写后同时失效工时与项目域。
- 通知/搜索/看板周边：列表分页、单条/全部已读、偏好、命令面板与结果页分页、空态与错误态。

## 八、未覆盖与建议的验证动作

本次为静态审查，以下需真实环境确认：

1. 迭代 start/close/reopen 的真实响应体（P0 复核，最关键）。
2. 附件上传→删除、评论删除的真实 409/403 路径。
3. 15s 客户端超时下，周报生成/风险建议的服务端最终状态与是否重复计费。
4. 项目负责人（非组织管理员）添加成员的 403 是否为产品有意约束。
5. 真实模型配置下的分析/拆解/周报/风险建议端到端（交付记录本身仍列缺证据）。

建议修复顺序（不改代码，仅排序）：P0-1 → P1-1/P1-2（数据与权限正确性）→ P1-3/P1-4（AI 配置与可重试性）→ P1-5/P1-6 → P1-7/P1-8（一致性与权限门控）→ P2。

---

静态依据汇总：前端 197 个 ts/tsx 文件（含测试与设计预览）、26 条业务路由、116 个实际调用点；服务端对应 controller/service 逐项对照。所有结论均可在上方文件与行号复核。
