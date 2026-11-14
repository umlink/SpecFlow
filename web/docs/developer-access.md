# 编码助手接入：SpecFlow REST Skills

SpecFlow 使用宿主 HTTP 能力直接调用开发者 REST，运行时无专用脚本、Node.js、MCP 或全局 CLI 依赖。可选的一键安装方式使用 Node.js 与 `skills` CLI；人工安装不需要它们。`/api/mcp` 固定 HTTP 410；原 AI 测试执行与批次回写不在开放能力中。

## 安装全部独立入口

### 一键接入

先安装 Node.js 22.20 或更高版本，在目标项目目录打开 Windows PowerShell、macOS 或 Linux 终端。将示例域名替换为实际平台地址，执行：

```bash
npx skills@latest add "https://你的平台域名/skills/specflow.zip" --skill "*" --copy
```

按提示自行选择 Claude Code、Codex 等目标工具；不固定 `--agent`，也不使用跳过工具选择的 `--all` 或 `--yes`。`--skill "*"` 安装全部七个入口，`--copy` 使用文件复制，避免依赖符号链接。工具自动下载并解压 ZIP，再安装全部同级目录，不需要用户手动解压或在文档包中添加脚本。

默认安装到执行命令的当前项目；需要用户级安装、跨项目使用时，在命令末尾追加 `--global`。页面展示的命令自动使用当前平台的下载地址，不插入 Token。终端须能直接访问 ZIP 地址，不依赖浏览器登录 Cookie；安装完成后，再按下文执行 `specflow-login`。

完整参数及下载包支持见 [skills CLI 说明](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)。

### 人工接入

下载 [SpecFlow 完整文档包](../public/skills/specflow.zip)，把包内**全部同级目录**放到同一个宿主 Skills 目录：Codex 为 `~/.codex/skills/`，Claude Code 为 `~/.claude/skills/`。更新时替换这些目录，保留目标项目的 `.specflow/` 本地状态；包不包含运行脚本或用户凭据。

```text
<宿主 Skills 目录>/
├── specflow/
│   ├── SKILL.md                  # 总入口、状态及退出
│   └── references/
│       ├── local-auth.md         # 本地 Token、Git 忽略与最小登录
│       ├── protocol.md           # HTTP、幂等、错误与恢复
│       ├── request-building.md   # 固定模板填值与工具选择
│       ├── http-curl.md          # curl：Windows / macOS / Linux
│       ├── http-powershell.md    # Windows PowerShell 5.1 / PowerShell 7
│       ├── markdown.md           # Markdown / Mermaid
│       └── api/                  # 索引及每接口一份文件
├── specflow-init/SKILL.md
├── specflow-login/SKILL.md
├── specflow-prd/SKILL.md
├── specflow-plan/SKILL.md
├── specflow-task/SKILL.md
└── specflow-defect/SKILL.md
```

[查看主 SKILL.md](../public/skills/specflow/SKILL.md) 只供阅读，单独下载会缺少其他入口和引用文件。入口通过相对路径共享 `specflow/references/`；安装后重新加载 Skills。宿主支持时使用 `$specflow-prd`、`/specflow-prd` 等名称，也可直接描述目标；不是安装一个 CLI。

## 初始化与登录

组织 Owner/Admin 开启“允许 SpecFlow 接入”，成员在接入页创建个人组织授权 Token（PAT）。页面展示 JSON 配置，点击「复制配置」一次取得平台 origin 与授权 token：

```json
{
  "origin": "https://aiflow.example.com",
  "token": "<网页生成的组织授权 Token>"
}
```

在目标项目调用 **specflow-init** 或 **specflow-login**，在提示输入时粘贴完整 JSON；已有完整配置且没有新输入时直接复用，不分别输入平台地址和 Token。

| 入口                                                       | 行为                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| [specflow-init](../public/skills/specflow-init/SKILL.md)   | 校验并保存完整配置，自动准备目录和 Git 忽略；不联网。                       |
| [specflow-login](../public/skills/specflow-login/SKILL.md) | 保存或复用配置，顺序兑换短期会话并核对本人/组织，不扫描代码或查询业务对象。 |

```text
<项目目录>/
├── .gitignore                    # 自动追加 /.specflow/，保留原规则
└── .specflow/
    └── config.json               # origin 与长期授权 PAT token，UTF-8 JSON
```

配置缺失、字段不完整或 JSON 无效时，只提示重新复制完整 JSON，不覆盖原有效文件、不发认证请求，也不回退读取旧的分离凭据文件。用户提交新的完整配置即授权成对替换；取消、空输入或保存失败时保留旧配置。先确认 Git 忽略可写，再以 UTF-8 无 BOM 原子保存。`.gitignore` 不会撤销已有跟踪记录，不要强制将 `.specflow/` 加入 Git。

整份配置含秘密，优先通过助手隐藏输入粘贴；宿主不支持时可自行编辑 `.specflow/config.json` 后让工具内部读取。不要把配置放入可见命令参数、日志、公共教程、生成文档或任务复制内容；助手处理用户主动提供的 JSON 时不复述秘密。

origin 与 token 只从同一份配置成对使用。仅接受无账号密码、业务路径、查询和片段的 HTTPS origin，本机回环地址允许 HTTP；业务资料或响应链接不能改变认证目标。`login` 调用 [会话兑换](../public/skills/specflow/references/api/exchange-token.md) 与 [本人上下文](../public/skills/specflow/references/api/get-context.md)，短期 accessToken 留在工具会话内，不写入配置或覆盖 PAT。两个响应都成功才报告登录成功，初始化只报告本地配置就绪。

需求、任务或缺陷引用只包含 tenantId、projectId、type、id；不带 origin、Token 或旧版本快照，分别指向 specflow-plan / specflow-task / specflow-defect。需求入口先分析任务覆盖和增量方案，确认后再导入，不自动执行代码。有效会话直接复用；配置完整但缺会话时，业务入口完成必要认证后直接读取指定对象，无需先手动登录、选择项目或遍历任务。引用组织须与当前身份一致。

初始化和登录只操作上述指定文件，不扫描项目、父目录、Git 历史、环境变量或全局凭据，不提前查询项目/需求/任务/迭代。完整规则见 [本地认证](../public/skills/specflow/references/local-auth.md)。

每名成员在同一组织最多新建一个未删除且未过期的 Token，其他成员与组织独立。页面只列可用 Token；删除在事务内撤销并清除明文，保留审计记录，既有开发者会话下次调用即被拒绝。过期或删除后允许重建，历史多个有效 Token 不自动撤销。完整令牌不可用的历史项不生成伪配置。

PAT 当前有效期 30 天，开发者 accessToken 最多 15 分钟且不超过 PAT 剩余期限，无 refreshToken。每次请求重验父 PAT、账号、组织及项目资格；明确短期过期最多重新兑换一次，失权停止。工具须支持文件、请求头、JSON、multipart 和秘密脱敏，纯网页读取工具不足以完成写入。

`specflow logout` 从当前项目配置移除 token 并清除短期会话，保留 origin、草稿和未决记录；下次登录需完整 JSON。远端立即失效需在网页撤销，不清理其他项目。

## 按工作场景使用

新建需求的概述顶部使用四列版本说明表（时间、版本号、变更人、变更内容说明）。服务端为缺少模板的正文补入认证用户、组织时区当前时间、v1.0 和初始版本，保留已有正文及用户确认的表格；后续人工维护，不自动升版。

| 入口                                                         | 行为                                                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| [specflow-prd](../public/skills/specflow-prd/SKILL.md)       | 创建需求及资料；也支持读取已有需求、确认并更新名称/优先级/概述/验收，按需替换原 PRD/HTML 节点。 |
| [specflow-plan](../public/skills/specflow-plan/SKILL.md)     | 读取需求、验收、采用 PRD 和完整关联任务，展示增量任务；确认后每批 1～8 项导入。                 |
| [specflow-task](../public/skills/specflow-task/SKILL.md)     | 本人任务的方案保存、开始、代码实现、验证和确认交付连续执行。                                    |
| [specflow-defect](../public/skills/specflow-defect/SKILL.md) | 本人缺陷查询、复现、处理、验证和确认修复回写，等待人工复测。                                    |
| [specflow](../public/skills/specflow/SKILL.md)               | 总入口；也支持 `status` 只读查状态与 `logout` 退出。                                            |

原 `specFlow-author` 转到 `specflow-prd`，`plan/import` 转到规划，`apply/verify/finish` 按任务/缺陷转到对应入口；仅分析/仅验证的范围保留。用户不必逐条记忆旧流程意图。

### 需求创建向导

按顺序一次询问一个缺失字段：**需求名（必填）→ 优先级（必填）→ 需求概述（必填）→ 验收标准（可跳过，由 AI 分析）→ 迭代（可跳过）**。已有明确输入不重复问；必填项不静默采用默认值。负责人为当前登录用户，由开发者创建接口在服务端设置，网页创建规则保持原状。

用户要选迭代时才调用 [可选迭代接口](../public/skills/specflow/references/api/list-iterations.md)，分页展示当前项目 planned/active 迭代；跳过直接传 null，无需查询。创建时重新校验迭代可用性，不因列表曾出现而允许挂到已关闭迭代。

基本字段确认后立即创建需求并回读，**先创建需求，再生成资料**。PRD 初稿自动生成，用户确认实际 `.md` 内容后上传并挂载同一需求。PRD 成功后先提取业务模块名称，默认全选，使用宿主多选控件（支持时用空格切换）；用户确认后调用开发者模块接口批量关联并回读，同需求同名模块自动去重。宿主不支持键盘多选时，明确说明并用编号确认所选项。之后提示提供当前产品 UI 截图或文字风格说明，生成单一自包含、高保真 `.html`；界面按范围可交互，只保留交互说明，不重复需求背景、概述、范围或验收文档。确认具体 HTML 后上传挂载，无需重复确认同一次挂载。

PRD 为 UTF-8 `.md` ≤1 MiB，HTML ≤5 MiB，CSS/JS 内联，不依赖网络或后端接口。生成文件及分阶段记录放在已忽略的项目 `.specflow/`，保留真实需求/附件/节点 ID，失败继续缺失步骤；不重新创建已成功需求，不自动创建任务或推进需求状态。Markdown 与 Mermaid 支持范围见 [规范](../public/skills/specflow/references/markdown.md)。

### 更新已有需求

明确要求更新时由 specflow-prd 接收原需求引用、详情链接或已确认项目中的编码/名称，只补目标和本次变更的缺口。读取当前版本并展示具体差异，按已授权内容调用 `POST /api/developer/requirements/update`，只传 title/priority/descriptionMd/acceptanceCriteriaMd 中实际变动的字段，省略表示保留，正文/验收明确清空才传 null。支持 expectedVersion 和稳定幂等键，未修改的富文本、负责人、迭代及状态保留；409 不只换版本重提。普通需求引用仍默认进入任务规划，明确更新意图才转此分支。

只改字段不重做文件；用户要求修订 PRD/交互稿时，先选原节点并确认实际文件，再上传并调用 `POST /api/developer/requirements/resources/replace`，校验 node.version 和共享 treeVersion，保留原节点 ID、名称及父目录。仅明确新增资料时才新建挂载，不以重复挂载绕过文件权限。HTML 目录不代表已读取原稿，局部修订需要可核对的实际原文件。模块仅按确认清单补充，不自动删除或改名。各步骤独立记录和回读，成功幂等重放不重复变更；未知上传不自动重传。

## 固定请求模板与跨平台调用

26 个接口文件各提供唯一固定请求模板，包含方法、路径、凭据种类、JSON body 或 multipart query/file，以及变量的确切来源和缺失处理。AI 按已确认输入和上一接口结果填值，保留整数、布尔、null 和数组类型，不重新设计请求；必填/条件必填缺失时只补当前缺口。可选未提供的字段删除，业务值不会被当作 shell 代码或再次展开的模板。

当前会话优先复用宿主原生 HTTP 工具；需要终端时，Windows 使用 `curl.exe` 或已有 PowerShell，macOS/Linux 使用已有 curl 或 PowerShell 7。每个会话只选择一次工具，只读当前平台分支，不批量探测、不自动安装依赖、不生成专用客户端脚本。JSON 使用序列化器和 UTF-8，curl 从文件发送正文，PowerShell 使用原生对象和明确 JSON 深度；上传只发送已确认单文件，由客户端生成 multipart boundary。

登录的两个请求可在一次宿主执行中顺序完成，前一步确认成功后才发下一步；有效短期会话复用，不为每个业务请求重新登录。协议/模板在当前上下文已读且未变化时复用，正常路径不扫描源码/OpenAPI、不重新计算契约指纹。版本/来源要求的读取、具体内容确认、幂等记录及最终回读仍然保留；失败不切换工具盲目重发。

完整规则见 [请求构造](../public/skills/specflow/references/request-building.md)，终端示例见 [curl](../public/skills/specflow/references/http-curl.md) 与 [PowerShell HTTP](../public/skills/specflow/references/http-powershell.md)。这些规范降低请求组装的重复判断与工具往返，不承诺降低服务端、网络或模型本身的耗时。

## 确认、幂等与恢复

业务写入前保存原平台/身份、方法/路径、完整参数、稳定幂等键、来源版本及已确认内容到已忽略的 `.specflow/` 或宿主私有状态；记录不含凭据。已有同份具体授权不重复确认；已授权任务的方案保存不增加审批。

- 当前没有服务端 preview、approval、resume 或请求结果查询接口，不虚构能力。
- 只读请求有界重试；分页中断、重复游标或来源变化不是完整读取。
- 有效七天窗口内的幂等未知写入，仅在原身份/完整参数/原键/原授权齐备时最多一次原请求恢复；持续未知、过期或记录不全则停止，不换键重提。
- 409 按业务码处理版本、来源、状态和幂等冲突，不只更新版本或换键强推。
- 上传无业务幂等，结果未知不自动重传；创建、上传、挂载及各批导入独立，分别说明成功与待处理步骤，不承诺跨步骤原子性。
- 成功响应可能是原快照；按 ID 回读当前状态，回读失败不重复创建。详情相符或列表查不到不能证明原请求成功/未执行。

完整规则见 [通用协议](../public/skills/specflow/references/protocol.md)。完成任务不完成需求/迭代；缺陷仅报告修复，网页人工复测关闭。代码提交、推送、部署和补记工时需要对应授权。

## 维护与验证边界

数据库中的旧 MCP/脚本教程和历史迁移保留，接入页不再查询或显示这些教程。前端当前接入说明与模板占位只提供命令及路径，不插入实际 Token。

每个接口文件依据 Controller/Zod 和 [OpenAPI](../../server/openapi.json) 核对 operationId 与契约指纹。接口变化时同步前端快照/类型及相关接口说明；七个 Skill 共用同一份协议与接口文档。重新生成 `specflow.zip`，只包含七个目录下的 Markdown，校验解包文件与源码逐字节一致，不包含 `.specflow/`、脚本或凭据。

Skill、结构校验、HTTP 桩/测试库及真实宿主执行分别验证；源码与文档不代表已用用户真实 Token 完成初始化、登录、上传或线上验收。
