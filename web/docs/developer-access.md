# 编码助手接入

当前提供组织级个人令牌、五个只读工具及两个本人任务回写工具。统一开发 Skill 已随网页提供，三个客户端共用同一正文；原生连接检查、对话确认验收和生产部署分别记录，不能把连接成功视为任务已完成。

## 开启与创建令牌

1. 目标环境先应用已提交迁移：在 `server/` 执行 `pnpm db:migrate:deploy`。生产迁移按部署流程执行。本轮仅自动应用了专用测试库，未修改共享开发库或生产库。
2. 组织 Owner/Admin 在组织设置开启“允许编码助手接入”，保存设置。
3. 当前组织成员打开左下角账号菜单 → 编码助手接入，输入设备名称并创建组织令牌。明文仅显示一次，存入本机个人环境变量 `AIFLOW_TOKEN`，不写入仓库或模型消息。
4. 同一令牌可用于本组织内多个有权项目；不能访问未加入项目、其他组织或他人个人 AI 分析会话。改密/恢复、撤销/过期或关闭组织接入都会使后续调用失败；普通网页退出只结束浏览器会话，组织令牌仍可单独撤销。

## Codex App / CLI

将以下条目加入客户端 MCP 配置（将域名替换为应用的同源 HTTPS 地址），并确保启动客户端的进程能读取 `AIFLOW_TOKEN`：

```toml
[mcp_servers.aiflow]
url = "https://aiflow.example.com/api/mcp"
bearer_token_env_var = "AIFLOW_TOKEN"
```

`bearer_token_env_var` 指定环境变量名，不是令牌值。参考[官方 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)。可用 `codex mcp add aiflow --url https://aiflow.example.com/api/mcp --bearer-token-env-var AIFLOW_TOKEN` 添加相同条目；已有配置时直接合并，避免重复。GUI启动的App需要在实际启动进程可见的环境中注入变量，设置后重新启动；不要把令牌发到对话中。未自动修改用户个人配置。

## Claude Code

在个人配置中使用 HTTP MCP，并通过环境变量展开 Authorization，避免将真实令牌写入仓库：

```json
{
  "mcpServers": {
    "aiflow": {
      "type": "http",
      "url": "https://aiflow.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${AIFLOW_TOKEN}" }
    }
  }
}
```

环境变量需在启动 Claude Code 前设置。配置规则见[官方 MCP 说明](https://code.claude.com/docs/en/mcp)。仓库 `.mcp.json` 首次启用须接受客户端的项目配置确认；也可在客户端个人配置中添加同等内容。本项目不要求OAuth登录。

## 安装与调用统一 Skill

唯一正文是[随应用发布的 SKILL.md](../public/skills/aiflow-development/SKILL.md)，网页“编码助手接入”可直接下载或复制当前环境的安装命令。它是公开的静态指导文件，不含令牌、组织或项目数据，随 `pnpm build` 原样发布到 `/skills/aiflow-development/SKILL.md`。

在**目标代码仓库**中选择对应路径，将下载文件保存为：

| 客户端      | 仓库内安装位置                               | 调用                               |
| ----------- | -------------------------------------------- | ---------------------------------- |
| Codex App   | `.agents/skills/aiflow-development/SKILL.md` | 技能选择器或 `$aiflow-development` |
| Codex CLI   | `.agents/skills/aiflow-development/SKILL.md` | `$aiflow-development` 或 `/skills` |
| Claude Code | `.claude/skills/aiflow-development/SKILL.md` | `/aiflow-development`              |

已有同名Skill时先保留副本，再更新同一文件。macOS/Linux可在仓库根目录执行网页生成的 `mkdir` 与 `curl --output` 命令；Windows可下载后按上述路径保存。两个Codex入口共用一个文件；同时使用Claude Code时，把同一正文放入其识别目录，不分别维护业务规则。重新打开会话后调用，先提示“读取 .aiflow.json，只列出本人任务，暂不修改状态”，核对实际组织与项目。

Skill来源与安装位置依据[Codex官方技能文档](https://learn.chatgpt.com/docs/build-skills)及[Claude Code技能文档](https://code.claude.com/docs/en/skills)。2026-10-30本机验证版本为Codex CLI `0.165.0-alpha.1.2`（含App所用app-server引擎）和Claude Code `2.1.238`；这是实测基线，不保证更老版本兼容。客户端必须支持Streamable HTTP、Bearer环境变量及文件Skill，缺少能力时应升级支持该能力的版本，不改成匿名连接。

## 仓库绑定与读取

仓库 `.aiflow.json` 仅保存非秘密配置，projectId 使用网页目标项目的 UUID，不能填写任务/需求的显示编码：

```json
{
  "serverUrl": "https://aiflow.example.com/api/mcp",
  "tenantId": "目标组织 UUID",
  "projectId": "当前项目 UUID",
  "tokenEnv": "AIFLOW_TOKEN"
}
```

这份文件不自动配置 MCP，也不授予权限。客户端读取后先调用 `get_project_context({"projectId":"当前项目 UUID"})`，核对返回的组织/项目与仓库绑定一致，再调用：

- `list_my_tasks`：只返回令牌本人的任务，默认推荐执行中/阻塞及需求明确或无需求的待办；按任务当前迭代分组，游标绑定当前用户、组织、项目与筛选。
- `list_requirements`：按需求自身当前迭代筛选，支持现有状态/负责人/编码等参数和游标；本切片不新增关键词全文检索参数。
- `get_requirement_context`：默认返回简述、独立验收标准（acceptanceCriteriaMd）、PRD 目录与未读标记、关联任务分页和迭代信息；继续读取关联任务时传 `taskCursor=tasks.pageInfo.nextCursor`，`taskLimit` 为1～100、默认20，不能跨需求复用游标。读取 PRD 时显式提供 `requirementId`、`resourceId`、`contentRevision`，逐份按需读取；变更/删除/类型不符明确失败。HTML 交互稿仅元数据。
- `get_task_context`：完整任务、关联需求/资料目录及各自迭代上下文；本人任务可经专用写工具修改，实际权限及版本仍由服务端提交时决定。

所有工具必须传 projectId，每次重验组织令牌及项目资格。输出含 `dataAsOf`；摘要和正文不混称，超出 1 MiB 响应预算明确报错。分页未结束或附件未读时，不能声称已了解全部资料。

MCP 主体内容是 JSON-RPC 工具结果，不套 REST 成功外壳。当前无跨请求会话，GET/DELETE 返回405，初始化/通知/工具调用使用POST。原生客户端无需Origin头；提供Origin时必须匹配服务端APP_ORIGIN，生产从同源应用入口接入。服务端复用现有 Nest/Fastify、权限和业务读取服务，不调用模型API。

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

正文支持 `{{mcpUrl}}`、`{{skillDownloadUrl}}`、`{{tenantId}}` 三个变量，未知变量拒绝保存，`${AIFLOW_TOKEN}` 原样保留；预览使用当前站点及虚拟组织 ID。禁止填写真实令牌。代码块复制是公共 Markdown 预览能力，复制代码原文并反馈结果，不执行命令。目标环境须应用 `20261102000100_developer_client_guides`；生产迁移仍按部署流程。
