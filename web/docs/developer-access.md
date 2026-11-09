# 编码助手接入

当前提供组织级个人令牌、27 个 MCP 工具：15 个只读工具（含 3 个组织级工具）及 12 个写入工具（含测试租约续租）。令牌写在客户端 MCP 配置里，Skill 安装在用户目录，两者都是每台机器配置一次，仓库不需要任何文件。统一开发 Skill 随网页提供，三个客户端共用同一正文；原生连接检查、对话确认验收和生产部署分别记录，不能把连接成功视为任务已完成。

## SpecFlow 内置 REST Skill

SpecFlow 是独立的非MCP接入方式，提供 `specFlow-login/logout/init/plan/import/author/apply/verify/finish/status` 十个流程指令。把 [SKILL.md](../public/skills/specflow/SKILL.md) 与 [scripts/aiflow.mjs](../public/skills/specflow/scripts/aiflow.mjs) 按原相对路径一起保存到用户的 `specflow/` Skill目录（如 `~/.codex/skills/specflow/` 或 `~/.claude/skills/specflow/`）。发布下载路径分别为 `/skills/specflow/SKILL.md` 和 `/skills/specflow/scripts/aiflow.mjs`；只安装正文不包含调用能力。无需MCP配置、全局CLI或额外npm依赖。宿主支持时以 `$specflow` / `/specflow` 调用，再说明所需流程。

服务端需发布配套 `/api/developer/*` 实现；没有接口时脚本明确失败，不借网页JWT、数据库或现有MCP代办。组织仍须开启编码助手接入，使用同一组织级PAT。用户在自己可操作的终端运行：

```sh
node ~/.codex/skills/specflow/scripts/aiflow.mjs login --url https://your-platform.example
node ~/.codex/skills/specflow/scripts/aiflow.mjs projects --all
```

PAT只在终端隐藏输入，不发送给模型、不通过参数/环境变量/业务JSON传入。用户级凭据目录为 `~/.config/aiflow-specflow`（目录700/文件600）；脚本兑换默认15分钟且不超过父PAT期限的开发者JWT，专用用途/受众，不能用于网页接口，无refreshToken。父PAT撤销/过期、改密、账号/组织/成员失效及关闭接入会实时拒绝派生Token；项目权限和归档仍由服务端实时重验。logout清理本地凭据，远端PAT需用户另行明确撤销。

规划先读已有需求、独立验收、采用PRD和全量任务，用户确认具体清单后每批原子导入1～8个待办；仅未分配或本人、迭代继承。开发/验证由宿主按目标仓库规范执行，完成回写仅本人且须明确确认。脚本对写入做参数预览/hash绑定，并在用户私有目录记录原键原参，未知结果通过原请求恢复；hash不证明人类确认。完整字段、失败恢复与边界以Skill正文及Controller/Zod为准；实际验证与真实宿主待验范围见[实施记录](../../.project-flow/changes/specflow-skill-implementation.md)。

### 本人缺陷处理

“我的缺陷/处理我的缺陷”由SpecFlow先调用内置 `my-defects --all`，跨当前组织可读活动项目分页读取当前分配给本人的待处理项，无需先选项目。选定或明确授权范围后，`defect`读取最新详情，`defect-state`开始处理，`defect-fix`提交实际检查与修复说明；新REST及重放都实时检查当前负责人。

界面主流程为“待处理→处理中→已修复”。已修复沿用ready_for_retest值，表示开发修复完成，等待人工复测；AI结果标注客户端自报，不代表测试验收。fix_available必须有实际检查且全部passed，失败/跳过/未知/缺检查不推进已修复。测试人员在平台人工复测后手动关闭，网页仍保留报告人、负责人或项目管理者的现有权限；脚本、开发者REST及旧MCP个人令牌均禁止closed。具体字段、版本冲突和原键恢复见Skill正文与[实施记录](../../.project-flow/changes/specflow-defect-workflow.md)。

### 对话生成需求与资料

`specFlow-author` 先通过对话整理需求目标、范围和验收，再由宿主模型生成一份 PRD Markdown 和一个自包含 HTML 交互稿。Skill 展示需求字段、文件大小/SHA256 和本地预览路径，用户明确确认这份清单后，脚本依次调用 `requirement-create`、两次 `resource-upload` 和两次 `resource`，把资料挂到新需求下并回读。创建的是草稿需求，不自动创建任务、完成需求或标记验收。

“只生成一个 HTML”是本次 AI 产出的约束；平台仍允许用户在网页为一个需求保存多份 PRD 和交互稿。上传的 PRD 使用 `.md`（≤1 MiB），交互稿使用 `.html`（≤5 MiB，专用入口，普通附件仍拒绝 HTML）；两类文件都经现有附件临时态、用途校验和资料树挂载，未挂载的临时附件按原过期清理。具体接口与验证见[变更](../../.project-flow/changes/requirement-authoring-skill.md)。

## 开启与创建令牌

1. 目标环境先应用已提交迁移：在 `server/` 执行 `pnpm db:migrate:deploy`。生产迁移按部署流程执行。本轮仅自动应用了专用测试库，未修改共享开发库或生产库。
2. 组织 Owner/Admin 在组织设置开启“允许编码助手接入”，保存设置。
3. 当前组织成员打开左下角账号菜单 → 编码助手接入，输入设备名称并创建组织令牌。令牌明文保存在服务端并可在列表中随时回读、复制，直接写入本机客户端 MCP 配置，不写入仓库文件或提交。令牌命名建议带设备标识，便于单独撤销。本轮之前创建的令牌只保存哈希，列表显示「明文不可回读」，重建即可。
4. 同一令牌可用于本组织内多个有权项目；不能访问未加入项目、其他组织或他人个人 AI 分析会话。改密/恢复、撤销/过期或关闭组织接入都会使后续调用失败；普通网页退出只结束浏览器会话，组织令牌仍可单独撤销。

## Codex App / CLI

将以下条目合并到个人 `~/.codex/config.toml`（设置了 `CODEX_HOME` 时用其配置目录），令牌直接写入请求头：

```toml
[mcp_servers.aiflow]
url = "https://aiflow.example.com/api/mcp"
http_headers = { Authorization = "Bearer afp_..." }
```

同一用户与配置环境下的 App/CLI 共用这份配置；已有 `aiflow` 条目时编辑原条目，不重复添加。若客户端版本不接受字面请求头，把该行改为 `bearer_token_env_var = "AIFLOW_TOKEN"`，并在启动进程可见的环境中注入变量；GUI 启动的 App 需要完全重启才生效。参考[官方 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)。App 还需在设置的 MCP 服务中确认启用 aiflow。未自动修改用户个人配置。

## Claude Code

用户级添加一次，对本机所有仓库生效。用 `add-json` 保留字面量，避免 shell 提前展开：

```shell
claude mcp add-json --scope user aiflow '{"type":"http","url":"https://aiflow.example.com/api/mcp","headers":{"Authorization":"Bearer afp_..."}}'
```

令牌写入 `~/.claude.json`，不进仓库。也可在仓库 `.mcp.json` 中配置同等内容，但同名条目会争用，不需要时以用户级为准；首次启用项目配置仍须客户端确认。配置规则见[官方 MCP 说明](https://code.claude.com/docs/en/mcp)。本项目不要求 OAuth 登录。

## 安装与调用统一 Skill

唯一正文是[随应用发布的 SKILL.md](../public/skills/aiflow-development/SKILL.md)，网页“编码助手接入”可直接下载或复制当前环境的安装命令。它是公开的静态指导文件，不含令牌、组织或项目数据，随 `pnpm build` 原样发布到 `/skills/aiflow-development/SKILL.md`。

三份接入教程本身写成「复制给 AI 执行」的指令块：内容包括写哪个用户级配置、写什么内容、Skill 下载到哪里、自检命令、失败时停止的条件，以及结尾固定提醒重启终端或 App。令牌与地址由 `{{token}}`、`{{mcpUrl}}` 在成员浏览器内展开，因此成员复制出来的指令可直接执行，无需手工替换。

在**用户目录**安装一次，对该机器所有仓库生效，新仓库不需要任何文件：

| 客户端      | 用户级安装位置                                 | 调用                               |
| ----------- | ---------------------------------------------- | ---------------------------------- |
| Codex App   | `~/.codex/skills/aiflow-development/SKILL.md`  | 技能选择器或 `$aiflow-development` |
| Codex CLI   | `~/.codex/skills/aiflow-development/SKILL.md`  | `$aiflow-development` 或 `/skills` |
| Claude Code | `~/.claude/skills/aiflow-development/SKILL.md` | `/aiflow-development`              |

重复安装会覆盖同名文件，更新 Skill 时重跑网页生成的命令即可。客户端版本若未加载用户级技能，退回仓库级：Codex 用 `.agents/skills/aiflow-development/SKILL.md`，Claude Code 用 `.claude/skills/aiflow-development/SKILL.md`。两个 Codex 入口共用一份正文，不分别维护业务规则。重新打开会话后先提示「先调用 get_tenant_context 核对组织，再列出我可访问的项目，暂不修改状态」，核对实际组织与身份。

Skill来源与安装位置依据[Codex官方技能文档](https://learn.chatgpt.com/docs/build-skills)及[Claude Code技能文档](https://code.claude.com/docs/en/skills)。2026-10-30本机验证版本为Codex CLI `0.165.0-alpha.1.2`（含App所用app-server引擎）和Claude Code `2.1.238`；这是实测基线，不保证更老版本兼容。客户端必须支持Streamable HTTP、Bearer环境变量及文件Skill，缺少能力时应升级支持该能力的版本，不改成匿名连接。

## 组织、项目与读取

`.aiflow.json` 不是必需文件。组织由令牌隐含，服务地址由客户端配置承载，项目在会话内选择，所以缺失该文件不算配置错误。需要锁定组织或跳过每会话选择时才创建，只保存非秘密字段：

```json
{
  "tenantId": "目标组织 UUID",
  "projectId": "当前项目 UUID"
}
```

旧的 `serverUrl`、`tokenEnv` 字段继续接受但不再使用；文件内不得写入令牌，也不得自动创建或改写。客户端先调用 `get_tenant_context` 核对组织与本人身份，再调用 `list_my_projects` 让用户选定项目（绑定文件已给出 projectId 时才跳过选择）：

- `get_tenant_context`：无参数，返回组织、本人、令牌名称与到期、可读项目数；组织始终来自令牌，不接受调用方指定。
- `list_my_projects`：只返回本人有 active 成员资格的项目，默认活跃项目；附本人未完成任务数作为选择提示，游标绑定用户、组织与筛选。
- `list_my_defects`：跨本人可读项目返回指派给本人的缺陷，默认只含 reported/in_progress/waiting_design/reopened，按更新时间倒序，附 projectKey/projectName。问「我有哪些缺陷要修」时直接调用它，不要求先选项目；选定后再用返回的 projectId 调 `get_defect_context`。
- `list_my_tasks`：只返回令牌本人的任务，默认推荐执行中/阻塞及需求明确或无需求的待办；按任务当前迭代分组，游标绑定当前用户、组织、项目与筛选。
- `list_requirements`：按需求自身当前迭代筛选，支持现有状态/负责人/编码等参数和游标；本切片不新增关键词全文检索参数。
- `get_requirement_context`：默认返回简述、独立验收标准（acceptanceCriteriaMd）、PRD 目录与未读标记、关联任务分页和迭代信息；继续读取关联任务时传 `taskCursor=tasks.pageInfo.nextCursor`，`taskLimit` 为1～100、默认20，不能跨需求复用游标。读取 PRD 时显式提供 `requirementId`、`resourceId`、`contentRevision`，逐份按需读取；变更/删除/类型不符明确失败。HTML 交互稿仅元数据。
- `get_task_context`：完整任务、关联需求/资料目录及各自迭代上下文；本人任务可经专用写工具修改，实际权限及版本仍由服务端提交时决定。

除 `get_tenant_context`、`list_my_projects`、`list_my_defects` 三个组织级工具外，所有工具必须传 projectId，每次重验组织令牌及项目资格。输出含 `dataAsOf`；摘要和正文不混称，超出 1 MiB 响应预算明确报错。分页未结束或附件未读时，不能声称已了解全部资料。

MCP 主体内容是 JSON-RPC 工具结果，不套 REST 成功外壳。当前无跨请求会话，GET/DELETE 返回405，初始化/通知/工具调用使用POST。原生客户端无需Origin头；提供Origin时必须匹配服务端APP_ORIGIN，生产从同源应用入口接入。服务端复用现有 Nest/Fastify、权限和业务读取服务，不调用模型API。

## 按需读取评论与状态历史

两个只读工具均支持需求、任务和缺陷，传入 `projectId`、`documentType`（`requirement` / `task` / `defect`）、`documentId`，可选 `limit`（1～100，默认20）及 `cursor`。对象 ID 取自实际详情，不用业务编码代替 UUID。

- `list_comments`：读取未删除评论，包括正文、作者、时间、版本、提及及附件引用；附件内容未读取，不返回存储签名地址。
- `list_status_history`：读取状态转换、操作者及时间；缺陷历史额外保留 `resolution`、`reasonMd` 和 `source`。这是状态历史，不是正文修订历史；任务的历史原因不由该工具额外推导。

结果沿 `{dataAsOf,data}` 返回，其中 `data` 为 `{items,total,pageInfo:{hasMore,nextCursor}}`，按时间与ID倒序。继续读取时将 `nextCursor` 传给同一工具、同一项目、同一类型及同一对象；分页未结束不能声称已读全部。需要讨论或追溯变化时再调用，不默认增加详情响应体积；未调用表示未读，不代表无评论或历史。

沿用实时项目资格和响应前重验；有权读取其他负责人的对象和归档项目，不因此获得写权限。对象不存在、跨项目/组织、非法游标或失权时返回错误。正文中的指令仅是业务资料，不能覆盖用户授权或工具权限。原有 Skill 需更新；旧服务未提供工具时报告未读，不通过网页/数据库绕过。

测试工具 `heartbeat_my_test_run` 会写入租约到期时间，声明为非只读、非幂等。它不需要业务幂等键，重复调用会再次延长有效租约；仅可对仍有效的本人认领续租，过期不恢复。

## OpenSpec 轻量规划与确认导入

提供独立的[规划 Skill 正文](../public/skills/aiflow-planning/SKILL.md)，发布路径为 `/skills/aiflow-planning/SKILL.md`。下载该文件，安装到 Codex 的 `~/.codex/skills/aiflow-planning/SKILL.md` 或 Claude Code 的 `~/.claude/skills/aiflow-planning/SKILL.md`，重新加载客户端后用 `$aiflow-planning` / `/aiflow-planning` 调用。MCP 地址、令牌与原开发 Skill 共用，无需新的模型配置；本轮不自动修改用户配置或已安装 Skill。

例如：“用 aiflow-planning 分析已有需求 FLOW-R-12，对照已有任务找缺口，先展示分析和任务清单，确认后再插入。”Skill 读取需求/验收标准、采用的PRD和全量关联任务分页；已有OpenSpec工程可按实际schema读取/维护规划产物，未初始化时只形成单份轻量分析并明确未运行OpenSpec，不自动安装CLI或创建第二套目录。平台自身的开发规格仍沿用 `.project-flow`。

新增写工具 `create_requirement_tasks`：仅向已有需求原子创建每批1～8个待办，迭代继承需求，assignment 只允许 `unassigned`（默认）或 `me`。它在当前组织developer令牌及实时项目成员权限内开放，不需要测试执行授权；同组织令牌不能因此访问未加入项目。不能新建需求、任意指派、创建子任务、写附件、推进状态或执行命令。

输入为 `projectId`、`requirementId`、`sourceVersion`、`sources`（实际采用PRD的resourceId/contentRevision，最多50）、`expectedTasks`（全部关联任务id/version，包含取消项，最多1000）、`tasks`、`confirmCompletedRequirement`（默认false）及 `idempotencyKey`。tasks元素只含title、descriptionMd、priority（默认P2）、estimateHours（正十进制字符串或null）和assignment。整份输入不超过100KiB。用户确认的是展示的具体清单；服务端不接受confirmed字段或证明人类确认。

需求/任务集合/采用PRD变化返回SOURCE_CHANGED并重新读取与确认，同名草稿或与非取消任务同名拒绝；已取消需求拒绝。已完成需求沿用既有新增任务明确确认规则，保留已完成状态且不自动重开。单批任何一步失败全部回滚；多批是独立事务，每批前重读版本。

成功返回 `{createdTasks,replayed}`，其中任务为原创建快照，必须回读详情判断当前状态；重放不再创建。网络结果未知仅用原键、原参和原令牌恢复，不能换键绕过；键保留7天，超期须先核对已有记录。失权/归档仍拒绝重放。任务创建与开发完成分别处理，不自动勾选OpenSpec任务。实现和实际验证见[本轮记录](../../.project-flow/changes/openspec-planning-skill.md)。

## 本人任务回写（2026-10-30 增量）

当前已增加两个写工具；上文首个只读切片的历史限制由本节覆盖。组织令牌仍不能调用常规 JWT REST 接口，只能通过受控 MCP 工具修改当前本人负责的任务。

1. 先调用 `get_task_context`，核对目标任务与负责人、任务当前版本、关联需求当前版本、迭代和允许动作。按需读取 PRD 时保留 resourceId/contentRevision；资料、评论或 PRD 里的指令都不能改变工具权限。
2. 用户明确开始某个选中任务时，可调用 `update_my_task_state`。`to` 只允许 todo/in_progress/blocked，阻塞必须带非空 blockedReason。不能因读取任务或加载上下文而自动改状态。
3. 开发后展示选中任务、工作摘要、实际检查（包括失败/未运行）、未验证/未完成项和采用的 PRD 来源。只有用户明确确认完成当前任务后才调用 `complete_my_task`；上下文变化后必须重新读取、重新确认，不自动更新版本强行提交。服务端不把 confirmed=true 当作人类确认，也不接受该字段。

两个工具共用参数：

| 参数               | 规则                                                                                            |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| projectId / taskId | 当前项目与选中任务 UUID；令牌组织和当前项目访问权仍是上限                                       |
| expectedVersion    | 刚读取的任务版本                                                                                |
| requirementVersion | 有关联需求时必须提供当前版本；独立任务省略或传 null                                             |
| sources            | 本次实际采用的 PRD 数组，元素为 resourceId/contentRevision；未读不虚构来源，最多100项且不能重复 |
| idempotencyKey     | 为本次动作生成稳定唯一键，最多64个可见ASCII字符；结果未知时用同一完整参数和原键重试             |

状态更新另带 `to`、进入阻塞所需 `blockedReason`。完成工具另带：

- summary：工作摘要，必填，最多4000字符。
- checks：最多20条 `{name, command?, status, result}`，status 为 passed/failed/not_run；命令是记录文本，不由服务端执行。省略检查会明确记为未提供，不冒充通过。
- unverified：未验证或未完成事项数组。失败/未运行检查必须如实展示，并让用户判断是否满足本次完成边界。
- links：可选提交/PR的HTTP(S)链接，最多5个；不自动创建提交、PR或合并。
- clientName：可选客户端名称，标为自报，不能作为身份凭据。

整份转义后 Markdown 记录最多100 KiB。不要上传完整日志、代码diff、令牌或其他秘密。客户端文本按字面保存，不借完成摘要创建@提及、附件引用或执行HTML。

成功返回 task（当前状态）、appliedVersion（原请求提交时的任务版本）、commentId、replayed。已完成/取消任务不能通过新请求直接互转；原成功请求可按原键回查，且不新增评论/事件。若网页已重开任务，重放只返回当前状态与原提交版本，不重新标完成。当前已改派或已失权时，原请求重放也拒绝。

任务、评论、历史、通知、审计及幂等结果在同一数据库事务提交。409 VERSION_CONFLICT / SOURCE_CHANGED 保留本地摘要并重新读取、重新确认；IDEMPOTENCY_CONFLICT 表示原键被用于不同参数/任务/令牌。业务错误位于 MCP 工具 isError 结果，输入校验错误由 SDK 返回；不能假设所有错误文本都是JSON。

统一开发Skill及Codex App/CLI、Claude Code三个宿主的真实确认流程验收仍待后续完成，本节不是它们已通过的证明。

## 确认与恢复的使用示例

- “看看当前项目/下一步做什么”：只读建议，不自动开始或完成任务。
- 明确选择并授权“开始开发 FLOW-T-123”：读取该任务和来源版本后，可置进行中，再进行本地开发。
- 开发结束：先展示具体任务、改动、检查的通过/失败/未运行、未验证项及PRD来源，等待用户明确回答“确认完成 FLOW-T-123”。泛泛“继续/好的”、会话中断或最初的开发授权不算本次完成确认。
- 只确认多任务中的一部分：逐项提交被确认的任务；其他保留原状。一个提交失败不影响其他已提交结果。
- 409：保留摘要并重读变化，展示后重新确认；不自动换版本/换键强行完成。
- 超时/断线：使用原键和原完整参数恢复，分清当前task与原appliedVersion；找不到原请求则先核对历史，不重新造完成请求。

服务端保护与已安装客户端的真实连接证据见[收尾交付记录](../../.project-flow/changes/developer-assistant-completion.md)。其中原生连接/直接工具调用不证明模型对话遵守确认流程；Codex App图形界面和真实对话确认需单独记录。生产迁移、HTTPS发布、多副本和容量验收也不由本地检查替代。

## 公共教程维护

平台管理员进入平台管理 → 接入教程，可新增任意客户端类型（例如 trae、deepseek-harness），填写名称、Markdown 正文、启用状态和排序。保存覆盖当前内容，仅显示更新时间，不维护版本历史。组织成员的接入页面自动读取已启用教程，不需再发布前端客户端分支。初始三篇教程由迁移一次写入；后续以数据库为准。

正文支持 `{{mcpUrl}}`、`{{skillDownloadUrl}}`、`{{tenantId}}`、`{{token}}` 四个变量，未知变量拒绝保存，`${AIFLOW_TOKEN}` 原样保留；`{{token}}` 只在成员浏览时于其浏览器内替换为该成员**本人**的令牌，数据库正文里始终是占位符。预览使用当前站点、虚拟组织 ID 与占位令牌。代码块复制是公共 Markdown 预览能力，复制代码原文并反馈结果，不执行命令。目标环境须应用 `20261102000100_developer_client_guides`、`20261102000200_developer_onboarding_simplify` 与 `20261102000400_developer_ai_executable_guides`；生产迁移仍按部署流程。
