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

排序：有本人进行中任务的项目优先，其次按 `updatedAt` 倒序。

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
- 文件内不再含任何秘密，因此**可以安全提交到仓库**，团队共享同一绑定；这同时消除了当前「绑定文件可能带令牌」的隐患。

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
- **B. 三份教程是否用迁移直接 UPDATE 现有库？** 迁移会覆盖管理员可能已做的编辑。推荐只更新种子内容并在发布说明中提示，由管理员在平台页确认后保存。
- **C. Codex 是否接受字面 `Authorization` 头？** 需在本机 CLI 实测后确定，决定 Codex 教程写哪个字段。
