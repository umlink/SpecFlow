# 编码助手接入精简：免 projectId、单一租户接口、令牌进客户端配置

## 目标与边界

把接入从「三步手工配置 + 手填项目 UUID」压到「配一次客户端 + 会话里选项目」。三项变化：

1. `projectId` 不再由用户输入：新增只读工具 `list_my_projects`，由编码助手在会话内列出候选、等用户选定。
2. 只保留一个「租户标识」入口：新增无参只读工具 `get_tenant_context`，一次返回当前令牌所属组织、本人身份与令牌有效期；仓库绑定文件最多只剩 `tenantId`，且可为空。
3. 令牌从环境变量改为直接写入客户端 MCP 配置文件（用户主目录，非仓库），取消 `Read-Host` / `setx` / `tokenEnv` 环节。

不改动的部分：写入前必须展示并等待用户确认、版本冲突与幂等键规则、归档项目只读、个人令牌的 `allowTestExecution` 权限、跨租户与项目成员资格的实时校验。本次是接入路径精简，不是授权模型放宽。

## 三条决定方案形态的技术事实

- **令牌不可能放进 `.aiflow.json` 并被 MCP 连接使用。** MCP 的 `Authorization` 头在传输层建立连接时送出，早于任何 Skill 或工具调用；Claude Code 的 `.mcp.json`、Codex 的 `config.toml` 都只能读自身配置或环境变量，无法读取仓库内文件。因此「令牌写配置文件」在技术上只能是**客户端配置文件**，不能是仓库绑定文件。把令牌写进 `.aiflow.json` 只会多一处随仓库提交的泄漏面，方案中明确排除。
- **项目标识必须由客户端侧提供，服务端无法自动推断。** `server/src/modules/developer-access/mcp.controller.ts` 现有 21 个工具的 `inputSchema` 全部要求 `projectId`，令牌认证只解析出 `tenantId`（`developer-tokens.service.ts: authenticate`）。省掉用户手填的唯一办法是提供一个「列我能访问的项目」的工具，让选择发生在会话内。
- **可访问必须按「active 项目成员」判定，否则选了就 404。** `access.service.ts: projectContext` 在无 active `project_members` 记录时抛 404，`owner/admin` 也不例外（`requireContent` 默认不为 `false`）。所以 `list_my_projects` 必须使用同一口径过滤，不能复用 `projects.service.ts: list` 里「管理员看全部」的分支——否则列表给出用户点进去读不到内容的项目，是确定的体验事故。

## 接入形态三档（待选）

文件与配置可以降到「每机器一次」，差别只在流程约束的来源：

| 形态 | 每仓库文件 | 每机器动作 | 流程约束来源 |
|---|---|---|---|
| L0 只配 MCP | 0 | 1 次客户端配置 | 仅工具描述 |
| L1 MCP + 用户级 Skill | 0 | 客户端配置 + Skill 各 1 次 | Skill 文档 + 工具描述 |
| L2 MCP + 仓库级 Skill（现状） | 2 | 每个新仓库重复 | Skill 文档 + 工具描述 |

- **L1 为推荐形态**：新仓库 clone 后零文件即可开工，换仓库无需重配 MCP。
- L0 可行但流程约束降级为提示词级别：回写确认、PRD 读取边界、版本/幂等/恢复规则失去确定性文档来源，长会话中容易被稀释。不建议作为默认，可作为「只要读写、不要流程」的显式选项。
- 选择 L0/L1 时，`list_my_projects` 的工具描述必须写明「不知道 projectId 时先调用本工具并把候选交给用户选择，不得猜测 UUID」。这是 L0 下唯一的约束来源，L1 下作为第二道保险。
- 用户级 Skill 的实际路径与生效范围需在目标客户端实测一次（Claude 侧有官方文档支持；Codex 侧官方文档站当前不可访问，仅社区口径）。

## 契约变更

### 客户端 MCP 配置的完整内容

只需四项，全部属于传输层：

| 字段 | 值 | 来源与约束 |
|---|---|---|
| 服务名 | `aiflow` | 决定工具前缀（如 `mcp__aiflow__list_my_projects`）；同机多组织时用 `aiflow-b` 区分 |
| 传输类型 | `http`（Streamable HTTP） | `mcp.controller.ts` 只接受 POST，无 SSE 通道、无 session id |
| 地址 | `https://<host>/api/mcp` | 必须以 `/api/mcp` 结尾；本机开发可用 loopback |
| 认证头 | `Authorization: Bearer afp_<43 位 base64url>` | 服务端正则严格匹配 `^Bearer afp_[A-Za-z0-9_-]{43}$`，不接受其他方案、不接受多余空格 |

Claude Code（用户级，写入 `~/.claude.json`）：

```bash
claude mcp add-json --scope user aiflow \
  '{"type":"http","url":"https://<host>/api/mcp","headers":{"Authorization":"Bearer afp_..."}}'
```

Codex（写入 `~/.codex/config.toml`）：

```toml
[mcp_servers.aiflow]
url = "https://<host>/api/mcp"
http_headers = { Authorization = "Bearer afp_..." }
```

若当前 Codex 版本不接受字面请求头，退回 `bearer_token_env_var = "AIFLOW_TOKEN"`（用户级环境变量设一次），其余不变。

地址在服务端受 `APP_ORIGIN` 约束：`mcp.controller.ts` 校验请求的 host 必须是 `APP_ORIGIN` 的主机名或其一（`127.0.0.1`/`localhost`/`::1`），且若客户端发送 `Origin` 头必须与 `APP_ORIGIN` 完全一致，否则 403。因此配置里的地址不能随意换成内网 IP 或别名主机名。

**不放进 MCP 配置的内容**：`projectId`、`tenantId`、`serverUrl`（与 url 重复）、`tokenEnv`（作废）。这四项都是业务绑定信息，MCP 认证只认令牌，令牌本身已隐含组织。

### 新增 MCP 工具（只读，`readOnlyHint`）

**`get_tenant_context`**，入参 `z.strictObject({})`：

```json
{
  "tenant": { "id": "uuid", "name": "组织名" },
  "userId": "uuid",
  "user": { "displayName": "姓名" },
  "token": { "name": "我的开发电脑", "expiresAt": "ISO", "allowTestExecution": false },
  "projectCount": 3
}
```

实现：`DeveloperContextService.tenantContext(actor)`，复用 `access.tenant(actor, actor.tenantId)` 完成用户/组织/组织开关校验，再按 `actor.personalTokenId` 读令牌元信息（只返回名称与到期时间，绝不返回 hash 或明文）。

**`list_my_projects`**，入参：

```
{ status?: 'active' | 'archived' = 'active', limit: 1–50 = 20, cursor?: string }
```

返回 `items[{ id, key, name, status, role, openTaskCount }]` + `total` + `pageInfo.nextCursor`。`openTaskCount` 用一次 `tasks.groupBy(projectId)` 统计本人 `todo/in_progress/blocked` 任务数，让用户一眼看出该去哪个项目干活。

排序：按 `updatedAt` 倒序、`id` 倒序，游标绑定用户、组织、状态与 limit。不按任务数排序——分页游标无法稳定表达计算字段，收益不值这个复杂度。

### `.aiflow.json` 不是必需品，降级为纯缓存

四个字段都能被替代：`projectId` 由会话选择替代；`tenantId` 由令牌隐含组织 + `get_tenant_context` 返回；`serverUrl` 由客户端配置本身承载（能建连即地址正确）；`tokenEnv` 随环境变量方案一并作废。因此**不建文件也必须能完整接入**。

可选内容：

```json
{ "tenantId": "uuid", "projectId": "可选：该仓库默认项目" }
```

解析优先级：仓库文件 → 会话选择。文件缺失时按会话选择走，不视为配置错误。

- `tenantId`：用于锁定组织，同机连接多个组织时防止误操作；单组织场景可不填。
- `projectId`：跳过每会话的项目选择；不填则每次会话选一次。
- 旧四字段文件（含 `serverUrl`、`tokenEnv`）继续接受，不报错、不要求迁移。
- 文件内不再含任何秘密，因此提交与否都不再是安全问题。本仓库已在 `.gitignore` 中忽略该文件（历史原因：它曾包含明文令牌），其他仓库是否提交由团队自行决定。
- 本轮同时从本仓库的 `.aiflow.json` 删除了明文令牌与 `serverUrl`、`tokenEnv`，只保留 `tenantId` 与 `projectId`；令牌是否轮换由用户决定。

明确不做：用户级映射（`~/.aiflow/state.json` 之类）。它会引入额外的状态文件、"读写本机映射"的 Skill 规则，以及项目改派后映射过期的处理；收益仅是省掉一次选择，不值得。若实际使用中每会话选择成为负担，再单独立项。

### 工具数与文档

21 → 23 个工具。需同步：`.project-flow/api-contracts.md` 的 MCP 段（工具数与「projectId 由工具参数指定」的表述）、`web/docs/developer-access.md`、`spec.md` 中关于绑定的 REQ/AC 条目、`progress.json` 与交付入口。

## 最小任务

### 切片 1：租户接口（可独立验收）

- `server/src/modules/developer-access/developer-context.service.ts`：新增 `tenantContext(actor)`。
- `server/src/modules/developer-access/mcp.controller.ts`：新增 `tenantResult()` 包装——现有 `result(projectId, action)` 在返回前调 `access.project` 复验，无项目入参的工具必须改为 `access.tenant` 复验，且保持「读后重新校验令牌」的既有顺序。
- 注册 `get_tenant_context`。

### 切片 2：项目列表与选择（核心）

- `developer-context.service.ts`：新增 `listMyProjects(actor, input)`，过滤条件与 `access.project` 的内容访问口径一致（active 成员），游标复用 `encodeCursor`，`resource: 'developer-projects'`。
- `mcp.controller.ts`：注册 `list_my_projects`。
- `web/public/skills/aiflow-development/SKILL.md`：
  - 删除 `tokenEnv`、环境变量设置、`projectId` 必填三处表述；
  - 「连接与边界」改为：读可选绑定文件 → 调 `get_tenant_context` → 绑定存在则比对 `tenantId`，不一致即停止 → 调 `list_my_projects` → 呈现候选（名称、编码、状态、本人待办数）→ **等用户明确选定** → 本会话记住 `projectId` → 后续所有工具显式携带；
  - 新增一句硬约束：令牌由客户端配置提供，Skill 不得读取、打印、复制，也不得写入任何文件或聊天记录；
  - 其余写入确认、版本、幂等、恢复规则逐条保留。

### 切片 3：配置生成与文案

- `web/src/features/developer-access/developer-access-page.tsx`：
  - 令牌提示从「保存到环境变量 AIFLOW_TOKEN」改为「写入客户端 MCP 配置（用户目录），不要写入仓库或聊天」；
  - 绑定卡片改为「组织标识（可选）」+ 两个复制按钮，分别产出 Claude 命令与 Codex 片段；**仅在刚创建令牌、持有明文时**填入真实令牌，否则用 `afp_你的令牌` 占位并提示重新创建；
  - 删除「替换为当前仓库的项目ID」。
- `web/public/skills/` 与三份教程 `server/prisma/migrations/20261102000100_developer_client_guides/guides/*.md`：改为「装客户端 → 建令牌 → 写客户端配置（含明文令牌）→ 装 Skill → 会话选项目」五步；正文不得出现真实令牌，只用 `afp_...` 占位。

## 验证计划

- 服务端集成（`server/test/developer-access.integration-spec.ts`）：无参 `get_tenant_context` 返回正确组织/本人/令牌；`list_my_projects` 只含本人 active 成员项目、默认不含归档、游标分页正确、owner 但非成员的项目不出现、跨组织令牌不可见他人项目；`get_tenant_context` 在开发者接入关闭时返回 403。
- Web 单测（`developer-access-page.test.tsx`）：复制内容正确、无明文令牌时禁用完整配置复制、占位替换不泄漏旧令牌。
- 原生宿主冒烟（`developer-native-hosts.integration-spec.ts`，默认 `skipIf`）：更新 `.aiflow.json` 写入字段与 `config.toml` 认证方式；把 `expect(tools).toHaveLength(7)` 改为不依赖具体数量的断言——该值与现网 21 个工具已不一致，说明此用例长期未运行，需一并修正。
- 命令：server `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration && pnpm db:validate && pnpm openapi:check`；web `pnpm typecheck && pnpm lint && pnpm test && pnpm api:check && pnpm build`。
- 真实客户端验收需人工一次：Claude CLI 与 Codex 各走一遍「无 `.aiflow.json` → 选项目 → 读任务 → 回写前确认」，并核对 `/mcp` 工具数与连接状态。Mock 或单元测试不能替代这一步。

## 风险与取舍

1. **令牌明文落用户目录。** 位置在 `~/.claude.json` / `~/.codex/config.toml`，不进仓库、不随代码分发；令牌 30 天到期、可单独撤销、权限限于本人任务与本人项目读取。代价是共享机器或主目录备份会带出可冒用的凭据。控制措施：令牌命名带机器标识以便精准撤销；教程明确「只写客户端配置，不写仓库」；页面保留撤销入口。若要缩短有效期，需另行改代码（当前固定 30 天）。
2. **每个会话需重选项目。** 用 `.aiflow.json` 的可选 `projectId` 缓存缓解；不缓存则每次启动多一轮交互，属可接受成本。
3. **同机多组织仍需两个 server 名**（如 `aiflow` 与 `aiflow-b`）。一个令牌只对应一个组织，这是既有模型，不在本次改动范围。
4. **Codex 的静态请求头支持需实测一次。** 计划使用 `[mcp_servers.aiflow] http_headers = { Authorization = "Bearer afp_..." }`；若当前版本不接受字面值，Codex 侧退回 `bearer_token_env_var`（用户级设一次环境变量），Claude 侧不受影响。
5. **用户级 Skill 的版本漂移。** 若将来把 Skill 装到用户目录，平台更新不会自动同步；本轮保持仓库级安装不动，仅精简内容。

## 待确认三点

- **A.（已定）`.aiflow.json` 非必需。** 保留为可选缓存，文件缺失即走会话选择；新仓库默认不建文件，老仓库原文件继续可用。
- **B.（已定）三份教程用一次内容-only 迁移更新。** 只改 `markdown` 与 `updated_at`，`type`、`name`、`enabled`、`sort_order` 不动。原推荐「只改种子」被否决：旧正文会把用户引回七步流程，而让管理员手改三篇长文不现实；代价是覆盖管理员可能已做的正文编辑，平台页可再次编辑。
- **C.（待实测）Codex 是否接受字面 `Authorization` 头？** 教程与页面按 `http_headers` 写，并在同一段给出 `bearer_token_env_var` 备选；原生冒烟用例仍走环境变量这条兼容路径，因此不阻塞发布。

## 实施记录（2026-11-02）

按 L1 落地：MCP 用户级一次、Skill 用户目录一次、仓库零文件。

### 改动文件

| 文件 | 变更 |
|---|---|
| `server/src/modules/developer-access/developer-context.service.ts` | 新增 `tenantInput`、`projectListInput`、`tenantContext()`、`listMyProjects()` |
| `server/src/modules/developer-access/mcp.controller.ts` | `result()` 首参改为 `string \| null`（组织级工具只复验令牌）；注册 `get_tenant_context`、`list_my_projects` |
| `server/test/developer-access.integration-spec.ts` | 工具清单加两项；新增组织级工具用例（组织来自令牌、仅列 active 成员项目、归档为空、严格入参拒绝注入、跨组织不可见） |
| `server/test/developer-native-hosts.integration-spec.ts` | `.aiflow.json` 改两字段；工具数断言 7 改为按名称断言（原值早已过期） |
| `server/prisma/migrations/20261102000200_developer_onboarding_simplify/` | 内容-only 迁移 + 三份新教程正文（guides/*.md 为可读副本） |
| `server/scripts/generate-developer-guides-seed.mjs` | 加注：已被新迁移取代，重跑会用旧七步正文覆盖已应用迁移 |
| `web/public/skills/aiflow-development/SKILL.md` | 令牌交给客户端配置；`.aiflow.json` 改为可选；新增「组织核对 → 项目选择 → 会话内固定」流程 |
| `web/src/features/developer-access/developer-access-page.tsx` | 删除仓库绑定卡片；新增 Claude/Codex 两条 MCP 配置与复制按钮（有明文时填真值，否则占位） |
| `web/src/features/developer-access/developer-access-page.test.tsx` | 路由切换断言改为组织名，新增配置内容与占位/真值切换用例 |
| `web/docs/developer-access.md` | 客户端配置、Skill 用户级路径、组织与项目选择、工具清单同步 |
| `.project-flow/api-contracts.md` | MCP 段工具数与组织级工具说明 |
| `.aiflow.json`（本仓库） | 删除明文令牌与 `serverUrl`/`tokenEnv`，只留 `tenantId` 与 `projectId` |

### 实际验证

- 服务端单元：20 文件 / 79 项通过。
- 服务端集成（真实 MySQL）：`developer-access` 1 文件 / 12 项通过（含新增用例）；`developer-guides` 1 文件 / 5 项通过。
- 前端单元：接入页与模板 2 文件 / 5 项通过。
- 类型与静态检查：两应用 `typecheck` 通过；改动文件定向 ESLint 通过；`prisma validate` 通过。
- 迁移试跑：在开发库的**回滚事务**中执行新迁移 3 条语句，三行正文分别更新为 2588 / 2819 / 2750 字符后整体回滚，确认十六进制字面量与 `WHERE type` 正确。

### 迁移应用（2026-11-02 14:52）

- 目标库：`krflow-dev`（腾讯云托管 MySQL）。执行 `pnpm db:migrate:deploy`，20 个迁移全部应用，`pnpm db:migrate:status` 返回「Database schema is up to date!」。
- 应用后实读三行：`codex-app` 2819 字符、`codex-cli` 2750 字符、`claude-code` 2588 字符；`enabled` 仍为 true、`sort_order` 仍为 0/10/20，`updated_at` 为本次执行时间。三份正文均含 `get_tenant_context`，均不含旧「七步」表述。
- 生产库未操作；生产仍需按部署流程执行同一迁移。
- 前端打包：`vite build` 输出到独立目录（`dist-verify`，事后删除）通过，仅有既存大 chunk 提示。

### 未执行与限制

- `pnpm build`、`openapi:check` 未通过：本机沙箱拦截了 `dist` 的批量删除（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`），与代码无关；类型层已由 `tsc --noEmit` 覆盖。需在无该限制的环境补跑。
- Prettier 检查未作为门槛：本机 Prettier 3.9.10 对**未改动**文件同样报错（如 `developer-access.dto.ts`），属版本/基线差异，未做批量格式化以免污染 diff。
- 未在真实 Codex App/CLI、Claude Code 中执行接入与模型对话；L1 的用户级 Skill 路径（尤其 Codex `~/.codex/skills`）仍需在目标版本实测一次。
- 安全边界变化：令牌明文现在位于用户目录的客户端配置；`.aiflow.json` 不再含任何秘密。本仓库原有明文令牌已从该文件移除，如该令牌曾出现在日志或备份中，建议撤销重建。
- 未提交、未推送、未部署。

## 第二轮：令牌后台可见 + 给 AI 执行的教程

### 目标

按用户要求取消「令牌只显示一次」：令牌明文保存、在接入页随时可读可复制；三份教程改成「复制给 AI 即可执行」的形态，执行完固定提醒重启终端或 App。

### 改动

| 文件 | 变更 |
|---|---|
| `server/prisma/schema.prisma`、迁移 `20261102000300_developer_token_plaintext` | `personal_access_tokens` 新增 `token_value VARCHAR(64) NULL`；`token_hash` 仍是登录查找键，认证路径未改 |
| `server/src/modules/developer-access/developer-tokens.service.ts` | 创建时同时写入明文与哈希；列表返回 `token`（历史令牌为 null） |
| `server/src/modules/developer-access/developer-access.dto.ts` | `tokenView` 增加 `token: string \| null` |
| `server/src/modules/developer-access/developer-guides.dto.ts` | 模板变量白名单加 `token` |
| `web/src/features/developer-access/guide-template.ts` | `guideContext(tenantId, token)` 与 `{{token}}` 分支，无令牌时回退占位符 |
| `web/src/features/developer-access/developer-access-page.tsx` | 删除一次性明文区块；列表每条显示令牌与复制按钮；配置与教程自动带入令牌；无可用令牌时区分「没有令牌」与「历史令牌不可回读」 |
| `web/src/features/platform/platform-developer-guides-panel.tsx` | 变量说明加 `{{token}}`，预览使用占位令牌 |
| 迁移 `20261102000400_developer_ai_executable_guides` | 三份教程改为「接入指令（复制给 AI）」+ 手动步骤 + 验证 + 常见问题 |
| `web/openapi.json`、`web/src/lib/api/schema.d.ts` | 按新契约重新生成 |

### 教程的执行结构

每份教程开头是一段可直接粘贴的指令块：客户端类型、服务地址、令牌、配置文件路径、Skill 路径与下载地址，然后是编号步骤（写配置 → 装 Skill → 自检 → 汇报），失败分类（401/403/配置无法解析/命令不存在）、边界（只写用户目录、不写仓库、不建 `.aiflow.json`、不改源码），最后一行固定输出「请重启终端或完全退出并重开 App」。令牌只出现在 `{{token}}` 占位符处，由浏览器在成员侧展开。

### 实际验证

- 服务端单元：20 文件 / 79 项通过；两应用 `typecheck`、改动目录 ESLint 通过。
- 服务端集成（真实 MySQL）：`developer-access` 12 项 + `developer-guides` 5 项 = 17 项通过，含新用例「令牌 owner 可回读明文、哈希不出现、他人列表看不到」与「`{{token}}` 不再按未知变量拒绝」。
- 前端：接入页与模板 5 项通过；`vite build` 独立目录通过。
- 契约：`tsc -p tsconfig.build.json` + `node dist/openapi-export.js` 重新导出，`server/openapi.json` 增 14 行、`schema.d.ts` 增 4 行，`web/openapi.json` 已同步。
- 迁移：`20261102000300`、`20261102000400` 已应用到 `krflow-dev`；同时把 `krflow_test` 从 `20261102000100` 补齐到最新（此前落后三个迁移）。应用后实读三份教程正文均含 `{{token}}` 与「复制给 AI」，长度 2436/2463/2521。

### 安全边界变化（明示）

- 令牌明文入库。任何能读 `personal_access_tokens` 表的人可直接冒用令牌；这是本轮按用户要求接受的取舍。撤销、到期、改密失效、组织关闭接入、项目成员资格等既有约束不变，认证仍走哈希查找，未改动登录路径。
- 本轮之前创建的令牌没有明文（列为 NULL），页面显示「明文不可回读，建议重建」；上线后需重建至少一个令牌才能自动填充配置与教程。
- `{{token}}` 只在成员浏览器内展开，数据库正文与接口返回的教程正文都不含任何真实令牌；平台预览使用占位符。

## 第三轮：缺陷入口与身份核对兜底

### 现象

真实客户端（Claude Code）里问「我有哪些 bug 需要修复」：`get_tenant_context` 连续两次返回「Error POSTing to endpoint」，随后 `list_my_projects` 正常，于是助手改为让用户先选项目——与「直接列出我要修的缺陷」的预期不符。

### 根因

1. **不是工具错误。** 该错误是客户端侧的请求失败。后端进程启动时间 15:47:12（增量编译触发的一次重启），客户端两次请求落在重启窗口内。随后用 curl 复测同一方法（含省略 `arguments` 字段）均返回 200，工具本身无缺陷。
2. **设计缺口。** 所有缺陷查询都以 `projectId` 为入参，Skill 没有「跨项目看我的缺陷」的入口，因此只能先让用户选项目。

### 改动

- 新增组织级工具 `list_my_defects`（23 → 24 个工具）：跨本人 active 成员项目，默认只含 `reported/in_progress/waiting_design/reopened`，按 `updatedAt` 倒序，附 `projectKey/projectName`；`status` 可覆盖，`limit/cursor` 与既有游标工具一致。实现位于 `developer-defects.service.ts: listMine`，注入 `PrismaService` 与 `AccessService`，先按 active 成员资格取可读项目，再按 `assigneeId` 过滤，与 `access.project` 的口径保持一致。
- `SKILL.md`：新增「问我的缺陷时先调用 `list_my_defects`，不要先要求选项目」；`get_tenant_context` 失败改为「重试一次 → 仍失败则选定项目后用 `get_project_context` 核对 tenantId 与 userId」，不再因此中断身份核对。
- 工具描述写明这就是「我有哪些 bug 要修」的入口，且改状态前必须带返回的 `projectId` 去读 `get_defect_context`。

### 验证

- 服务端集成 13 项通过，新增用例覆盖：只返回本人可读项目的缺陷、默认排除 `closed`、`status:['closed']` 可显式取回、`projectKey` 非空。
- 本机实测（真实端点）：`tools/list` 24 个工具；`list_my_defects` 返回 `DEMO-D-1 / reported / P2 / DEMO`，与网页数据一致。
- 前端与契约未变（MCP 工具不进 OpenAPI），无需重新生成快照。
- **需要重新下载 Skill** 才会拿到新指引：用户级副本不会随服务端更新自动同步。
