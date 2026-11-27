# 编码助手接入：SpecFlow REST Skills

SpecFlow Skills 使用宿主 HTTP 能力直接调用开发者 REST，运行时无专用脚本、Node.js、MCP 或全局 CLI 依赖。可选的一键安装方式使用 Node.js 与 `skills` CLI；人工安装不需要它们。历史 MCP 路由已移除；宿主通过 specflow-test 和开发者 REST 直接执行与回写单条用例。

## 安装全部独立入口

### 一键接入

先安装 Node.js 22.20 或更高版本，在目标项目目录打开 Windows PowerShell、macOS 或 Linux 终端。将示例域名替换为实际平台地址，执行：

```bash
npx skills@latest add "https://你的平台域名/skills/specflow.zip" --skill "*" --copy
```

按提示自行选择 Claude Code、Codex 等目标工具；不固定 `--agent`，也不使用跳过工具选择的 `--all` 或 `--yes`。`--skill "*"` 安装全部八个入口，`--copy` 使用文件复制，避免依赖符号链接。工具自动下载并解压 ZIP，再安装全部同级目录，不需要用户手动解压或在文档包中添加脚本。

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
├── specflow-test/SKILL.md
├── specflow-task/SKILL.md
└── specflow-defect/SKILL.md
```

[查看主 SKILL.md](../public/skills/specflow/SKILL.md) 只供阅读，单独下载会缺少其他入口和引用文件。入口通过相对路径共享 `specflow/references/`；安装后重新加载 Skills。宿主支持时使用 `$specflow-prd`、`/specflow-prd` 等名称，也可直接描述目标；不是安装一个 CLI。

## 初始化与登录

组织 Owner/Admin 开启“允许 SpecFlow 接入”，成员在接入页创建个人组织授权 Token（PAT）。页面展示 JSON 配置，点击「复制配置」一次取得平台 origin 与授权 token：

```json
{
  "origin": "https://specflow.example.com",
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

需求、任务、缺陷或用例引用只包含 tenantId、projectId、type、id，不带 origin、Token 或旧版本快照。需求由 specflow 按目标路由到任务拆解或用例生成，未明确时先选择；任务、缺陷、用例分别指向 specflow-task / specflow-defect / specflow-test。先展示清单并确认后写入，不自动从生成转入执行。有效会话直接复用；配置完整但缺会话时，业务入口完成必要认证后直接读取指定对象，无需先手动登录、选择项目或遍历任务。引用组织须与当前身份一致。

初始化和登录只操作上述指定文件，不扫描项目、父目录、Git 历史、环境变量或全局凭据，不提前查询项目/需求/任务/迭代。完整规则见 [本地认证](../public/skills/specflow/references/local-auth.md)。

每名成员在同一组织最多新建一个未删除且未过期的 Token，其他成员与组织独立。页面只列可用 Token；删除在事务内撤销并清除明文，保留审计记录，既有开发者会话下次调用即被拒绝。过期或删除后允许重建，历史多个有效 Token 不自动撤销。完整令牌不可用的历史项不生成伪配置。

PAT 当前有效期 30 天，开发者 accessToken 最多 15 分钟且不超过 PAT 剩余期限，无 refreshToken。每次请求重验父 PAT、账号、组织及项目资格；明确短期过期最多重新兑换一次，失权停止。工具须支持文件、请求头、JSON、multipart 和秘密脱敏，纯网页读取工具不足以完成写入。

`specflow logout` 从当前项目配置移除 token 并清除短期会话，保留 origin、草稿和未决记录；下次登录需完整 JSON。远端立即失效需在网页撤销，不清理其他项目。

## 按工作场景使用

- **产品**用 `specflow-prd` 澄清及维护需求，用 `specflow-plan` 拆解增量任务。需求页的「复制任务拆解指令」将当前需求交给外部助手。规则修订时把受影响的验收场景写清，供开发和测试复用。
- **开发**用 `specflow-task` 按已确认场景实现和验证。平台用例尚未生成时可以先开发，按目标仓库的约定执行可用检查，并在交付中记录覆盖缺口。已有相关用例时可用「复制冒烟自测」。本人缺陷用 `specflow-defect` 修复，复用原场景提交证据。
- **测试**从需求生成增量用例，或在用例详情用「复制正式测试」执行现有用例。正式测试与冒烟各自登记，缺陷由网页人工复测。角色是协作分工，实际操作仍由项目权限和对象状态决定。

新建需求的概述顶部使用四列版本说明表（时间、版本号、变更人、变更内容说明）。服务端为缺少模板的正文补入认证用户、组织时区当前时间、v1.0 和初始版本，保留已有正文及用户确认的表格；后续人工维护，不自动升版。

| 入口                                                         | 行为                                                                                            |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| [specflow-prd](../public/skills/specflow-prd/SKILL.md)       | 创建需求及资料；也支持读取已有需求、确认并更新名称/优先级/概述/验收，按需替换原 PRD/HTML 节点。 |
| [specflow-test](../public/skills/specflow-test/SKILL.md)     | 从需求生成用例、确认保存；直接更新、执行并简短回写，或确认永久删除用例。                        |
| [specflow-plan](../public/skills/specflow-plan/SKILL.md)     | 读取需求、验收、采用 PRD 和完整关联任务，展示增量任务；确认后每批 1～8 项导入。                 |
| [specflow-task](../public/skills/specflow-task/SKILL.md)     | 核对并复用有效方案，缺失/过期或确需修改时才保存；必要开始、实现、验证及确认交付连续执行。       |
| [specflow-defect](../public/skills/specflow-defect/SKILL.md) | 本人缺陷查询、复现、处理、验证和确认修复回写，等待人工复测。                                    |
| [specflow](../public/skills/specflow/SKILL.md)               | 总入口；也支持 `status` 只读查状态与 `logout` 退出。                                            |

原 `specFlow-author` 转到 `specflow-prd`，`plan/import` 转到规划，`apply/verify/finish` 按任务/缺陷转到对应入口；仅分析/仅验证的范围保留。用户不必逐条记忆旧流程意图。

只读取当前入口、当前接口的必要段落；首次 HTTP 读正常请求规则，业务写入前读记录与恢复约束，遇到异常再展开错误分支。相同上下文内复用已读说明、传输方式和有效会话，不为每步重新登录、查项目或加载全部文档。ready 方案仍须核对当前代码及来源读取前后指纹，适用则跳过保存及其伴随回读；需保存时保留设计前后指纹核对、版本校验和规定回读。任务已进行中不重复开始，最终交付确认及回写保留。验证按目标仓库的最小充分范围执行，相关代码/环境不变且结果可核验时复用，不重复相同覆盖。

用户追加「仅验证、仅回写、继续某步」优先于网页复制模板。任务交付与缺陷修复可核对已有证据后仅回写。正式和冒烟可分别登记既有结果，核对执行时的版本、来源与环境，跳过重跑及预写 pending。继续时只补尚未完成的步骤，结果未知沿原请求恢复，最终回执提供可打开的对象路径。

### 需求创建向导

以下描述完整需求资料向导，仅在本次要求包含相应产物时继续。明确只创建需求则在创建并回读后结束；仅需要部分资料就跳过其他阶段，产物范围不明先确认，不自动补齐 PRD、模块或 HTML。

通过宿主 `useQuestion` 或等价控件一次收集缺失的独立字段，包括需求名、优先级、需求概述、验收来源和是否排入迭代。文本宿主使用一份编号问题。部分作答只追问缺项，跳过迭代不查询候选；生成的验收标准仍在创建前展示。负责人为当前登录用户，由开发者创建接口在服务端设置，网页创建规则保持原状。

用户要选迭代时才调用 [可选迭代接口](../public/skills/specflow/references/api/list-iterations.md)，分页展示当前项目待开始、开发中、测试中和待发布的迭代；跳过直接传 null，无需查询。创建时重新校验迭代可用性，不因列表曾出现而允许挂到已发布迭代。

只要拆分建议或草稿时，可直接用已给材料整理。小需求写操作条件与结果，跨角色流程用状态交接串起来，局部修订只改受影响的规则和验收。具体见 [PRD 写作与拆分](../public/skills/specflow-prd/references/prd-writing.md)。

完整创建向导中，基本字段确认后立即创建需求并回读，**先创建需求，再生成资料**。PRD 初稿自动生成，用户确认实际 `.md` 内容后上传并挂载同一需求。PRD 成功后先提取业务模块名称，默认全选，使用宿主多选控件（支持时用空格切换）；用户确认后调用开发者模块接口批量关联并回读，同需求同名模块自动去重。宿主不支持键盘多选时，明确说明并用编号确认所选项。之后提示提供当前产品 UI 截图或文字风格说明，生成自包含 `.html` 或带相对依赖的 `.zip` 静态交互稿；界面按范围可交互，只保留交互说明，不重复需求背景、概述、范围或验收文档。确认具体 HTML/ZIP 后上传挂载，无需重复确认同一次挂载。

PRD 为 UTF-8 `.md` ≤1 MiB，HTML/ZIP ≤5 MiB。HTML 自包含；ZIP 保留相对依赖，最多 128 文件、展开合计 20 MiB、单文件 5 MiB，默认入口根目录 index.html；无默认入口先选择 HTML。不依赖外部网络或真实后端接口，工程构建由宿主本地完成。生成文件及分阶段记录放在已忽略的项目 `.specflow/`，保留真实需求/附件/节点 ID，失败继续缺失步骤；不重新创建已成功需求，不自动创建任务或推进需求状态。Markdown 与 Mermaid 支持范围见 [规范](../public/skills/specflow/references/markdown.md)。

### 更新已有需求

明确要求更新时由 specflow-prd 接收原需求引用、详情链接或已确认项目中的编码/名称，只补目标和本次变更的缺口。读取当前版本并展示具体差异，按已授权内容调用 `POST /api/developer/requirements/update`，只传 title/priority/descriptionMd/acceptanceCriteriaMd 中实际变动的字段，省略表示保留，正文/验收明确清空才传 null。支持 expectedVersion 和稳定幂等键，未修改的富文本、负责人、迭代及状态保留；409 不只换版本重提。普通需求引用按明确目标进入任务拆解或用例生成，缺少意图时先选择；明确更新意图进入此分支。 写入成功响应只含 id/version/updatedAt 和本次修改字段，资料写入只含节点标识与版本；业务模块新增/重命名返回增量项及集合版本，完整详情或列表按需回读。

只改字段不重做文件；用户要求修订 PRD/交互稿时，先选原节点并确认实际文件，再上传并调用 `POST /api/developer/requirements/resources/replace`，校验 node.version 和共享 treeVersion，保留原节点 ID、名称及父目录。仅明确新增资料时才新建挂载，不以重复挂载绕过文件权限。HTML 目录不代表已读取原稿，局部修订需要可核对的实际原文件。模块仅按确认清单补充，不自动删除或改名。各步骤独立记录和回读，成功幂等重放不重复变更；未知上传不自动重传。

## 固定请求模板与跨平台调用

各接口文件各提供唯一固定请求模板，包含方法、路径、凭据种类、JSON body 或 multipart query/file，以及变量的确切来源和缺失处理。AI 按已确认输入和上一接口结果填值，保留整数、布尔、null 和数组类型，不重新设计请求；必填/条件必填缺失时只补当前缺口。可选未提供的字段删除，业务值不会被当作 shell 代码或再次展开的模板。

当前会话优先复用宿主原生 HTTP 工具；需要终端时，Windows 使用 `curl.exe` 或已有 PowerShell，macOS/Linux 使用已有 curl 或 PowerShell 7。每个会话只选择一次工具，只读当前平台分支，不批量探测、不自动安装依赖、不生成专用客户端脚本。JSON 使用序列化器和 UTF-8，curl 从文件发送正文，PowerShell 使用原生对象和明确 JSON 深度；上传只发送已确认单文件，由客户端生成 multipart boundary。

登录的两个请求可在一次宿主执行中顺序完成，前一步确认成功后才发下一步；有效短期会话复用，不为每个业务请求重新登录。协议/模板在当前上下文已读且未变化时复用，正常路径不扫描源码/OpenAPI、不重新计算契约指纹。版本/来源要求的读取、具体内容确认、幂等记录及最终回读仍然保留；失败不切换工具盲目重发。

完整规则见 [请求构造](../public/skills/specflow/references/request-building.md)，终端示例见 [curl](../public/skills/specflow/references/http-curl.md) 与 [PowerShell HTTP](../public/skills/specflow/references/http-powershell.md)。这些规范降低请求组装的重复判断与工具往返，不承诺降低服务端、网络或模型本身的耗时。

## 确认、幂等与恢复

业务写入前保存原平台/身份、方法/路径、完整参数、接口支持时的稳定幂等键、来源版本及已确认内容到已忽略的 `.specflow/` 或宿主私有状态；记录不含凭据。已有同份具体授权不重复确认；已授权任务的方案保存不增加审批。

- 当前没有服务端 preview、approval、resume 或请求结果查询接口，不虚构能力。
- 只读请求有界重试；分页中断、重复游标或来源变化不是完整读取。
- 有效七天窗口内的幂等未知写入，仅在原身份/完整参数/原键/原授权齐备时最多一次原请求恢复；持续未知、过期或记录不全则停止，不换键重提。
- 409 按业务码处理版本、来源、状态和幂等冲突，不只更新版本或换键强推。
- 上传无业务幂等，结果未知不自动重传；创建、上传、挂载及各批导入独立，分别说明成功与待处理步骤，不承诺跨步骤原子性。
- 成功响应可能是原快照；按 ID 回读当前状态，回读失败不重复创建。详情相符或列表查不到不能证明原请求成功/未执行。

完整规则见 [通用协议](../public/skills/specflow/references/protocol.md)。完成任务不完成需求/迭代；缺陷仅报告修复，网页人工复测关闭。代码提交、推送、部署和补记工时需要对应授权。

## 维护与验证边界

数据库中的旧 MCP/脚本教程和历史迁移保留，接入页不再查询或显示这些教程。前端当前接入说明与模板占位只提供命令及路径，不插入实际 Token。

每个接口文件依据 Controller/Zod 和 [OpenAPI](../../server/openapi.json) 核对 operationId 与契约指纹。接口变化时同步前端快照/类型及相关接口说明；八个 Skill 共用同一份协议与接口文档。重新生成 `specflow.zip`，只包含八个目录下的 Markdown，校验解包文件与源码逐字节一致，不包含 `.specflow/`、脚本或凭据。

Skill、结构校验、HTTP 桩/测试库及真实宿主执行分别验证；源码与文档不代表已用用户真实 Token 完成初始化、登录、上传或线上验收。

## 独立开始、澄清与测试用例

项目来源为明确选择、网页引用或同 origin/本人/组织的已确认业务状态；认证 `config.json` 仅存 origin/token，不读写 projectId。业务分析与设计遵循 [公共标准](../public/skills/specflow/references/execution.md#业务分析与技术设计)：规则可判定，设计仅展开实际风险，严禁无必要过度设计和范围扩写；小改动不凑方案/报告。只对本次 diff 自审，验收点和主要风险有证据、无相关未解失败且限制已说明即停止扩测；文档及 ZIP 检查不代表宿主执行验收，最终完成/修复回写仍须确认。

所有项目及网页分发的 SpecFlow Skill 遇到语义不明、逻辑不确定、规则冲突或扩散性假设必须停止，列出影响及可选方案并向用户确认，直至明确。不能写“待确认”后继续依赖该假设的生成或执行。业务模块、任务、用例必须先展示具体清单，确认后写入；没有回复不算确认。

需求引用可直接选择任务拆解或 [specflow-test](../public/skills/specflow-test/SKILL.md) 生成用例；已有需求可单独整理 PRD/交互稿/模块，不强制从新建走完整流程。本人任务/缺陷支持独立新建或字段更新，保留原状态和交付流程。资料更新替换原节点，不增加重复文件。

缺陷快捷修复：在缺陷详情页点击「复制给 AI」，把完整内容粘贴给助手，即进入 [specflow-defect](../public/skills/specflow-defect/SKILL.md)。已有有效配置或会话时直接读取目标详情，从问题描述的四节提取复现和判定依据。只在缺少关键证据时补读对应的来源用例、需求或评论。复制指令授权开始处理，最终修复摘要及证据确认后才回写，仍由网页人工复测关闭；已关闭或待复测的缺陷不自动重开。

新版 SpecFlow 新建时随提单内容确认一个 [缺陷类型](../public/skills/specflow/references/api/create-defect.md#缺陷类型)。查询本人缺陷和读取上下文返回 `category`；「需求不明确」先澄清缺失或冲突的规则，再按明确的预期执行。

仅查询、仅分析、仅验证和已有交付的完成回写按各入口局部分支执行，不自动落入完整开发流程；查询不扫描代码，分析/验证不修改代码或写平台。用例增量清单中的更新项保留原 ID 和 stepId，调用更新接口，不重复新建；执行结果仅沿本次开始/回写的版本续写，第三方编辑或来源变化时停止回写并比较变化，不刷新版本覆盖旧结论。来源比较由 Skill 在提交前核对，用例更新/执行接口只原子保护用例版本。

用例支持查询、新建、更新、执行回写、停用/恢复及永久删除。宿主根据已确认的来源生成用例，每条新增用例提交实际读取的 `sources.snapshotId` 和 `data.basisText`（资料位置及决定预期的规则）。服务端在需求锁内复核快照 ID、需求、PRD 和模块版本。人工新建、编辑依据选填，修改依据保留原始快照。执行使用真实工具，开始/阻塞为 pending，实际完成才 passed/failed；摘要最多 1000 字并保留审计，未执行不标通过。任务仍按技术方案、开始及确认交付回写，内容精简到结果、必要证据和未完成项。

仅用例支持本包永久删除：创建者或项目管理者可删 active/retired，用例有任何关联缺陷时拒绝；要求实时访问、项目可写、需求未取消和 version 匹配。Skill 展示逐项对象及不可恢复影响并取得确认；不级联其他对象，保留审计与来源快照。其他对象本次不增加删除入口。缺陷新建必须关联同项目需求，来源用例可解析需求；已关闭缺陷只能通过网页按权限重开后编辑。任务/缺陷字段更新和模块重命名沿用版本校验、无幂等保护，未知结果不自动重试；其余接口恢复能力分别见接口文件。

用例的冒烟自测使用[独立回写接口](../public/skills/specflow/references/api/record-test-case-smoke.md)。保留验证起点的用例版本及采用资料，获得写回授权后提交当前结论，再回读核对。Mock 通过、自测失败和验证受阻必须附简短说明。

## Skill 版本与发布

Skill 包版本独立于应用版本；整包统一版本，接入页显示平台发布版本，每个 Skill 的 metadata.version 与版本行标识本地文件。使用“specflow version”查看本次加载版本，“检查 SpecFlow 更新”与可信平台公开元数据比较。登录成功后每个宿主会话最多检查一次，有新版才提醒；不增加每次任务的请求，不自动覆盖或安装。版本元数据不可用不影响成功登录，旧无版本包需先手动更新一次。宿主可能继续持有旧会话指令，更新文件后按宿主要求重新加载。安装命令中的 `skills@latest` 指安装器版本，实际 Skill 版本以平台发布信息与本次加载版本为准。详情见 [版本规则](../public/skills/specflow/references/version.md)。

发布者以 [specflow-release.json](../specflow-release.json) 为唯一版本来源，维护 version、releasedAt 和简短 changes。发布后的内容变化必须升版：兼容修复/说明用 PATCH、兼容新增能力用 MINOR、不兼容使用方式变更用 MAJOR；同一开发批次可重复打包校验，不为每次编辑升版，不覆盖已发布版本的不同内容。

在仓库根目录执行（仅发布维护需要 Python 3 标准库，分发 Skill 运行不依赖它）：

```sh
python3 web/scripts/package-specflow.py
python3 web/scripts/package-specflow.py --check
```

打包命令同步全部 Skill 版本、生成公开 `web/public/skills/specflow-release.json` 并重建 Markdown ZIP；检查模式不改文件，核对服务端 OpenAPI 与每份接口模板及指纹、公开源与本仓库 `.agents/skills` 的 Markdown、版本清单及 ZIP 内容。同步内置副本后再执行检查。接入页从同一版本源编译，版本源变化须在正式发布前构建，并将网页与公开元数据、ZIP 一起发布；仅规则文档和结构未变的版本数据修订，先做内容、格式及打包一致性检查，不为开发批次内每次编辑重复构建。消费代码、构建或加载逻辑变化仍按根约定验证。不要仅替换 ZIP 而留下旧版本信息；不在包中包含凭据、脚本或用户状态。项目内安装副本由安装/同步更新，打包命令不覆盖它们的本地修改。

## 当前能力边界

平台不再提供模型、聊天或生成草稿，推理由宿主自行完成。原八个 Skill 保持不变：`specflow-prd` 可只分析；`specflow-test` 可独立分析当前覆盖，或按用例来源快照分页比较历史影响。资料可按指定修订读取 PRD 原文、HTML 静态语义或原始文件；编辑 HTML/ZIP 必须下载原字节或原包，不能以静态文本重建。缺少历史基线或存在歧义时先确认，不自动退回当前资料。新增只读接口见 [接口索引](../public/skills/specflow/references/api/index.md)。

升级须同时更新服务、网页和完整 Skill 包，版本以发布清单与安装文件为准；权限、清单确认、交付确认及关键步骤精简回写规则保持不变。
