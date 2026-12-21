<h1 align="center">SpecFlow</h1>

<p align="center"><strong>开源、可自托管的研发协作平台，支持 Codex、Claude Code 等 AI 编程助手</strong></p>

<p align="center">把需求交给你常用的编码助手，把交付结果留在团队的项目里。</p>

<p align="center">
  <strong><a href="http://101.34.52.229">在线体验 ↗</a></strong> ·
  <a href="docs/local-development.md">本地搭建</a> ·
  <a href="deploy/README.md">私有化部署</a> ·
  <a href="#specflow-skill-工作流">AI 协作</a> ·
  <a href="#工时与项目投入">工时与项目投入</a> ·
  <a href="#开发与贡献">参与贡献</a> ·
  <a href="LICENSE">MIT 许可</a>
</p>

<p align="center">
  <a href="#specflow-skill-工作流"><img src="docs/assets/readme/specflow-skill.svg" alt="SpecFlow Skill 文档包"></a>
  <a href="#本地启动"><img src="docs/assets/readme/nodejs.svg" alt="Node.js 22.23.4"></a>
  <a href="#本地启动"><img src="docs/assets/readme/pnpm.svg" alt="pnpm 10.33.4"></a>
  <a href="deploy/README.md"><img src="docs/assets/readme/docker-compose.svg" alt="Docker Compose 部署"></a>
</p>

产品、开发和测试可以在同一个 Web 工作区维护需求与 PRD、安排迭代、跟踪任务和缺陷、核对测试结果与项目投入。**日常协作无需安装 Skill，也无需配置大模型 API Key。**

接入 SpecFlow Skill 后，开发人员可以从任务详情复制指令，让编码助手在自己的代码仓库里读取验收标准、执行开发和验证。团队成员在原任务里就能查看技术方案和交付记录。

## 快速开始

| 你的目标               | 从这里开始                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 先看看产品             | [打开在线体验](http://101.34.52.229)，选择下方的[体验账号](#在线体验账号)登录。                                     |
| 在本机体验示例项目     | 按[本地搭建指南](docs/local-development.md)选择「快速体验」，用演示账号进入「研发协作演示」，查看关联的需求和任务。 |
| 给团队部署独立实例     | 按[部署指南](deploy/README.md)配置 Docker Compose、数据库、网关和平台管理员。                                       |
| 将现有实例接入编码助手 | 从[安装、初始化与登录](#安装初始化与登录)开始，在团队的业务代码仓库中使用 Skill。                                   |

### 在线体验账号

打开 [SpecFlow 在线体验](http://101.34.52.229)，按角色选择账号。四个账号的**统一密码为 `12345678`**。

| 账号         | 角色       |
| ------------ | ---------- |
| `demo_owner` | 租户所有者 |
| `demo_admin` | 租户管理员 |
| `demo_dev`   | 普通开发   |
| `demo_qa`    | 普通测试   |

这些账号仅用于在线体验。体验站使用 HTTP，账号公开共享，请只填写测试数据，勿上传内部资料或输入真实凭据。

### 本地启动

推荐 Node.js **22.23.4**、pnpm **10.33.4** 和独立的 MySQL 8.4 开发库。首次运行需要安装依赖、配置服务端、执行迁移并初始化账号。可以自己按[指南](docs/local-development.md)操作，也可以在本仓库中把这段话发给编码助手：

```text
按 docs/local-development.md 的快速体验路径从零启动 SpecFlow。
保留已有配置和服务，使用全新的本地空库，初始化平台管理员和演示数据。
按第 7 步验证服务、登录和演示项目，报告访问地址、账号名和验证结果。不要输出密码或密钥。
```

已完成初始化后，启动 MySQL，在仓库根目录的两个终端分别运行 `pnpm --dir server start:dev` 和 `pnpm --dir web dev`，再打开 [Web 工作区](http://127.0.0.1:5173)。

## SpecFlow Skill 工作流

以开发一条任务为例，在任务详情选择「AI 助手 → 执行开发」或「继续开发」，把指令粘贴到目标仓库中的编码助手。助手按你的权限读取任务、关联需求、采用的 PRD 和已确认的澄清，开始或恢复开发时同步项目 AI 编程规则。

### 从需求到交付

```mermaid
flowchart LR
    R["需求与验收标准"] --> P["核对并拆解任务"]
    P -->|确认后导入| D["助手在代码仓库中开发"]
    D --> V["验证与复核"]
    V -->|回写方案与证据| H["团队查看交付记录"]
    R --> Q["设计用例并确认保存"]
    Q --> T["执行测试"]
    T -->|发现缺陷| F["复现与修复"]
    F -->|确认后回写| M["网页人工复测"]
```

| 团队成员   | 可以交给助手的工作                                                                                                                                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 产品       | [起草或更新需求与 PRD](web/public/skills/specflow/references/prd.md)，整理待明确项，补齐验收标准。                                                                                                                      |
| 开发       | [核对已有任务和预估工时](web/public/skills/specflow/references/plan.md)，[开发本人任务](web/public/skills/specflow/references/task.md)，也可以单独[只读审查交付证据](web/public/skills/specflow/references/review.md)。 |
| 测试       | [分析覆盖并生成用例](web/public/skills/specflow/references/test.md)，分别登记冒烟自测和正式测试结果。正式测试需要明确提出。                                                                                             |
| 缺陷处理人 | [复现并修复本人缺陷](web/public/skills/specflow/references/defect.md)，经确认回写修复证据，交由测试人员在网页复测。                                                                                                     |

只需要分析或验证时，直接说明范围。任务和用例清单确认后再保存。明确要求把某一需求自动开发至完成时，助手可按[自动开发授权](web/public/skills/specflow/references/execution.md#自动开发授权)导入必要的增量任务并执行。

### 调用示例

将编号换成项目中的实际编号，或直接复制网页生成的指令。

```text
$specflow 查看 DEMO-R-12 的待明确项，只列清单。
$specflow 拆解 DEMO-R-12，先核对已有任务，展示清单和预估工时。
$specflow 复核 DEMO-T-23 的验收证据，列出阻断和待核实项。
```

### 安装、初始化与登录

1. 在工作区的「SpecFlow Skill 接入教程」复制安装命令，在**目标代码仓库**中执行，按提示选择编码助手并重新加载 Skills。一键安装需要 Node.js 22.20 或更高版本，也可[下载完整包](web/public/skills/specflow.zip)并按[人工接入说明](web/docs/developer-access.md#人工接入)安装。
2. 请组织 Owner 或 Admin 开启「允许 SpecFlow 接入」。在接入页创建个人组织授权 Token，点击「复制配置」。
3. 在助手中执行 `$specflow 初始化`，通过隐藏输入或[本地配置文件](web/docs/developer-access.md#初始化与登录)提供配置。再执行 `$specflow 登录`，核对当前用户和组织。

目标仓库的 `.specflow/` 可能包含授权凭据、需求原文、草稿和未完成的写入记录。将 `/.specflow/` 加入该仓库的 `.gitignore`，不要提交或分享。遇到中断时先按[恢复说明](web/docs/developer-access.md#确认幂等与恢复)核对结果，避免重复提交。

## 工时与项目投入

从一次任务开发到临时评审、沟通和排查，成员都可以记录实际投入。项目管理者可将任务估算与全周期实际工时对照。

- **个人工时**按周查看跨项目投入，按自然月查看工时和记录天数，点开日期可查明细或补填。未填提醒按组织工作周判断。
- **项目投入**支持按日期、任务、需求和迭代筛选明细。有权限的管理者可以查看成员投入并导出 Excel。
- **组织规则**统一设置时区、工作日、标准日工时、填报步长、每日上限和可编辑窗口。

### 在编码助手里填报当天工时

助手先查询当天已有工时，再根据仓库中可核实的工作补记，或按你的描述记录单笔投入。提交后回读新增记录和当天合计。

```text
$specflow 填报工时
$specflow 填报工时 10h
$specflow 填报工时 修复筛选问题 2h
$specflow 填报工时 DEMO-T-23 完成导入异常处理 1.5小时
```

前两条按全天目标补记，默认目标为 8 小时。后两条按本笔时长记到当前项目，带完整任务编号时会核对并关联任务。已有当天记录时会先列出事项和用时，供填报人核对或调整。[工时填报说明](web/docs/developer-access.md#本人工时填报)

## 核心能力

| 场景             | 能力                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 工作台与项目概览 | 从工作台查看个人任务、需求、缺陷和最近动态。在项目概览查看成员负载、逾期和阻塞事项。                                                    |
| 需求与资料       | 维护需求描述、验收标准、版本化 Markdown PRD 与 HTML/ZIP 交互稿。在需求详情查看变更记录和待明确项结论。                                  |
| 任务与迭代       | 用列表、看板、子任务和技术方案组织开发。支持并行迭代、开发到发布的阶段管理、发布前风险确认与操作记录。                                  |
| 测试与缺陷       | 用例按需求和业务模块维护，支持 Excel/XMind 导入和导出。分别记录冒烟与正式测试结果，从失败用例登记缺陷，跟踪修复、人工复测、重开和关闭。 |
| 工时与统计       | 记录任务和非任务投入，提供个人周表和月历、项目投入分析、权限内明细与 Excel 导出。                                                       |
| 团队协作与权限   | 支持多组织隔离、项目成员与角色管理，以及评论和 @、站内通知、组织内搜索、私有附件、按权限导出及操作审计。                                |

完整对象关系与业务规则见[产品设计](docs/product-design.md)和[权限体系](docs/permissions.md)。

## 架构与技术栈

```mermaid
flowchart LR
    U["团队成员"] --> W["Web 工作区"]
    C["外部编码助手"] <-->|开发与验证| R["目标代码仓库"]
    W -->|Web API| S["NestJS 业务服务"]
    C <-->|SpecFlow Skill / 开发者 REST| S
    S --> D[("MySQL")]
    S -->|可选| K["七牛私有文件存储"]
```

Web API 与开发者 REST 共用业务服务。服务端按当前身份、组织和项目权限校验请求，关键写入使用版本校验、幂等和事务。模型由外部编码助手提供，代码修改和验证在目标仓库完成。

| 目录                 | 职责                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------- |
| [`web/`](web/)       | React、TypeScript、Vite 与 shadcn/ui。提供协作界面和 SpecFlow Skill 安装包。          |
| [`server/`](server/) | NestJS、Fastify、Zod、Prisma 与 MySQL。负责业务服务、权限、OpenAPI 契约与数据库迁移。 |
| [`deploy/`](deploy/) | Docker Compose、Nginx、网关与运维配置。                                               |
| [`docs/`](docs/)     | 本地搭建、产品设计与权限说明。                                                        |

## 部署与运行

[Docker Compose 部署指南](deploy/README.md)覆盖 MySQL 8.4、一次性迁移、应用副本、Nginx 和备份恢复。默认在 `127.0.0.1:8080` 提供内部 HTTP 入口，对外访问由网关配置 HTTPS。升级时先应用迁移，再启动使用新结构的应用。

## 开发与贡献

欢迎报告问题、提出功能建议或提交改动。开发 SpecFlow 本身时，人和编码助手都可以从 [AGENTS.md](AGENTS.md) 开始，无需先安装 SpecFlow Skill。

1. **准备环境**。从自己的 Fork 或可写分支开始，按[本地搭建指南](docs/local-development.md)运行项目。前后端各自维护依赖和锁文件。
2. **修改与验证**。按改动范围阅读 [Web 开发与验证](web/README.md)或 [Server 开发与验证](server/README.md)。改动接口时同步下方契约。修改 Skill 时按[分发维护说明](web/docs/developer-access.md#维护与验证边界)更新副本和安装包。
3. **提交合并请求**。说明要解决的问题、行为变化、复现或验证步骤、实际结果及尚未验证的部分。涉及界面时可附脱敏的操作示例。

### 接口契约

<details>
<summary>修改 Controller 或 Zod 契约后，展开查看同步与检查命令</summary>

从服务端导出 OpenAPI，再同步前端快照与类型。

```sh
pnpm --dir server openapi:export
cp server/openapi.json web/openapi.json
pnpm --dir web api:generate
pnpm --dir web api:check
```

PowerShell 使用 `Copy-Item server/openapi.json web/openapi.json` 复制快照。也可以单独检查当前契约是否同步。

```sh
pnpm --dir server openapi:check
pnpm --dir web api:check
```

服务端检查比较源码与快照，前端检查比较两份快照和生成类型。

</details>

## 文档导航

| 想了解什么          | 从这里开始                                                                                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 从空库运行与排障    | [本地环境搭建与启动指南](docs/local-development.md)                                                                                                            |
| 产品流程和权限      | [产品设计](docs/product-design.md) · [权限体系](docs/permissions.md)                                                                                           |
| 在业务项目中使用 AI | [Skill 入口](web/public/skills/specflow/SKILL.md) · [接入与恢复](web/docs/developer-access.md) · [工时填报](web/public/skills/specflow/references/dailyrpt.md) |
| 修改 SpecFlow 前端  | [Web 编码约定](web/AGENTS.md) · [开发规范](web/docs/development.md) · [UI 风格](web/docs/ui-design.md)                                                         |
| 修改 SpecFlow 后端  | [Server 编码约定](server/AGENTS.md) · [开发规范](server/docs/development.md) · [OpenAPI](server/openapi.json)                                                  |
| 部署与维护          | [部署、监控与恢复](deploy/README.md)                                                                                                                           |
| 尚未实施的想法      | [暂缓的产品提案](docs/product-backlog.md)                                                                                                                      |

## 常见问题

**在线体验和本地演示用同一套账号吗？**

在线体验使用上方的[共享账号](#在线体验账号)。本地账号由你在自己的数据库中初始化，密码由你设置。首次本地体验请使用演示账号进入示例项目，平台管理员不会自动加入演示组织。

**必须使用 Codex 或配置大模型吗？**

Web 工作区可以独立运行。需要 AI 协作时，选用能加载 SpecFlow Skill 并访问平台的编码助手，例如 Codex 或 Claude Code。模型与相关凭据由你在助手侧配置。

**需要把整个代码仓库上传到 SpecFlow 吗？**

不需要。助手在目标仓库工作，通过开发者 REST 获取业务上下文，再将方案、验证结果等写回平台。使用外部助手前，请按团队要求核对该助手的数据处理设置。

**不用七牛能运行哪些功能？**

需求、任务、迭代、测试、缺陷和工时等基础业务均可使用。私有附件和交互稿需要[对象存储与预览配置](deploy/README.md#七牛与交互稿预览)。

## 问题反馈与安全

普通问题请在仓库的 Issues 中附上版本或提交号、复现步骤、预期和实际结果。接口异常可附请求路径、HTTP 状态、业务码和 `requestId`。功能建议请说明使用场景和希望解决的问题。

提交前移除日志、示例和截图中的令牌、Cookie、密码及内部业务数据。涉及安全漏洞时，请通过仓库托管平台提供的私密报告入口或私下联系维护者，避免在公开 Issue 中披露利用细节。

## 许可

SpecFlow 使用 [MIT 许可证](LICENSE)。
