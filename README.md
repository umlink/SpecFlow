<h1 align="center">SpecFlow</h1>

<p align="center"><strong>把需求交给你常用的编码助手，把交付结果留在团队的项目里。</strong></p>

<p align="center">
  <a href="#specflow-skill-工作流"><img src="docs/assets/readme/specflow-skill.svg" alt="SpecFlow Skill 文档包"></a>
  <a href="#本地启动"><img src="docs/assets/readme/nodejs.svg" alt="Node.js 22.23.4"></a>
  <a href="#本地启动"><img src="docs/assets/readme/pnpm.svg" alt="pnpm 10.33.4"></a>
  <a href="deploy/README.md"><img src="docs/assets/readme/docker-compose.svg" alt="Docker Compose 部署"></a>
</p>

<p align="center">
  <a href="#specflow-skill-工作流">SpecFlow Skill 工作流</a> ·
  <a href="#工时与项目投入">工时与项目投入</a> ·
  <a href="#核心能力">核心能力</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#部署与运行">部署与运行</a> ·
  <a href="#开发指南">开发指南</a> ·
  <a href="#文档导航">文档导航</a>
</p>

SpecFlow 是可自托管的研发协作平台。产品、开发和测试在同一项目里管理需求、PRD、迭代、任务、用例、缺陷和工时。通过 SpecFlow Skill，团队可以继续使用 Codex、Claude Code 等编码助手，把项目里的需求和验收标准带进代码仓库，再把方案、实际验证结果和交付记录写回对应事项。

## SpecFlow Skill 工作流

**从页面复制指令，在熟悉的编码助手里继续。** 例如打开一条开发任务，在详情页选择「AI 助手 → 执行开发」或「继续开发」，把指令粘贴到目标仓库里的助手。助手用你的身份读取任务、关联需求、采用的 PRD 和已确认的澄清，在开始或恢复编码时同步项目 AI 编程规则。你无需手动搬运背景，团队也能在任务详情里查看技术方案和交付证据。

### 从需求到交付

```mermaid
flowchart TD
    R["澄清需求与验收标准，维护 PRD 和交互稿"]
    R --> P["拆解增量任务，确认后导入"]
    R -->|明确要求自动开发| A["补拆并导入缺失的本人任务"]
    A --> D
    R --> Q["分析测试覆盖，确认后保存用例"]
    P --> D["执行本人任务，在目标仓库实现"]
    D --> V["按验收标准验证与复核，回写任务交付"]
    Q --> T["执行用例，分别登记冒烟或正式结果"]
    T -->|发现缺陷| F["复现、修复并回写证据"]
    F --> H["回到网页人工复测"]
```

| 团队分工 | 怎样用 Skill 协作                                                                                                                                                                                                                                              |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 产品     | 通过[需求与资料](web/public/skills/specflow/references/prd.md) 起草或更新需求、PRD 和交互稿，补齐验收标准并确认待明确项。通过[任务规划](web/public/skills/specflow/references/plan.md) 核对已有任务，拆出缺少的工作和预估工时，确认清单后导入。                |
| 开发     | 通过[任务开发](web/public/skills/specflow/references/task.md) 执行选中的本人任务，复用适用的技术方案，在目标仓库实现和验证，通过必要验收与复核后回写。也可通过[交付审查](web/public/skills/specflow/references/review.md) 独立只读复核改动、验收证据和阻断项。 |
| 测试     | 通过[测试用例](web/public/skills/specflow/references/test.md) 按需求和采用的资料分析覆盖，确认业务模块与用例清单后保存。详情页可复制冒烟自测指令，正式测试需在助手中明确要求，两类结果各自登记。                                                               |
| 缺陷处理 | 通过[缺陷处理](web/public/skills/specflow/references/defect.md) 读取本人缺陷的复现步骤、实际结果、期望结果和环境，修复并验证，经确认回写证据，由测试人员回到网页复测。                                                                                         |

### 按当前工作进入

只安装一个 `$specflow`，直接说明目标。正在评审就查待明确项，接手已有任务就从任务详情进入，有用例就直接执行。助手也支持只分析、只验证、按授权补录已有结果，以及从上次的步骤继续。遇到未明确的业务规则，可以登记到需求下待产品确认，其他已有依据的工作继续推进。

### 调用示例

将示例编号换成项目里的实际编号，或直接使用网页上复制的指令。

```text
$specflow 查看 DEMO-R-12 的待明确项，只列清单。
$specflow 拆解 DEMO-R-12，先核对已有任务，展示清单和预估工时。
$specflow 复核 DEMO-T-23 的验收证据，列出阻断和待核实项。
```

编码助手在目标仓库负责分析、修改和验证，SpecFlow 提供项目上下文、权限校验和正式记录。任务和用例清单、缺陷修复回写等按各入口的规则确认。首次使用从[安装、初始化与登录](#安装初始化与登录)开始，完整入口及状态、更新、退出等操作见 [`specflow` 总入口](web/public/skills/specflow/SKILL.md)。

## 工时与项目投入

**当天的工作随手记，项目投入随时可查。** 工时既可关联任务，也可以记录评审、沟通、排查等非任务工作。

- **个人工时看板**按周看跨项目投入，按自然月看工时和记录天数，点开日期可查逐笔明细或补填。月历标注节日和农历，未填提醒按组织工作周判断。
- **项目工时**提供投入分析与工时明细，工时明细可按日期、任务、需求、迭代等条件筛选，投入分析可对照任务全周期的实际投入和估算。有权限的项目管理者还可以查看各成员投入、筛选成员明细并导出 Excel。
- **组织工时规则**统一维护时区、工作日、标准日工时、填报步长、每日上限和可编辑窗口。

### 在编码助手里填报当天工时

[工时填报](web/public/skills/specflow/references/dailyrpt.md) 可以根据当前仓库当天可核实的开发工作拆分本人日报工时，也可以按一句话记录单笔投入。助手先查当天已有工时，排除已填的任务、缺陷和事项，提交后回读实际新增和当天合计。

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

## 快速开始

已有 SpecFlow 实例时，先安装 Skill，再从手头的任务、用例或缺陷进入。需要自建实例时，可在本地启动，或按 [Docker Compose 部署指南](deploy/README.md)配置自托管环境。

### 安装、初始化与登录

1. **安装完整包。** 打开工作区内的「SpecFlow Skill 接入教程」，复制页面生成的安装命令，在目标代码仓库根目录执行。下例中的地址换成实际平台地址。按终端提示选择使用的助手，安装后重新加载 Skills。

   ```sh
   npx skills@latest add "https://specflow.example.com/skills/specflow.zip" --skill specflow --copy
   ```

   一键安装使用 Node.js 22.20 或更高版本。也可以[下载完整 Skill 包](web/public/skills/specflow.zip)，将包内唯一的 `specflow/` 目录完整复制到宿主的 Skills 目录。[安装方式与宿主目录](web/docs/developer-access.md#安装-specflow)

2. **创建个人组织授权 Token。** 由组织 Owner 或 Admin 开启「允许 SpecFlow 接入」。在接入页创建 PAT，点击「复制配置」取得包含 `origin` 和 `token` 的完整 JSON。平台支持 HTTP 和 HTTPS。HTTP 明文传输凭据，建议优先使用 HTTPS。
3. **在助手中调用 `$specflow 初始化`。** 用隐藏输入提供完整配置，或按接入文档在目标仓库本地保存配置文件。初始化准备被 Git 忽略的 `.specflow/config.json` 和 `.specflow/project-map.md`。项目地图记录模块入口和验证命令，供后续执行按需定位。
4. **调用 `$specflow 登录`。** 助手用配置兑换短期会话，成功后可核对登录用户和组织。之后从网页复制业务指令即可继续。网页复制的业务引用只携带对象定位，授权配置通过宿主私有输入或本地文件提供。[认证、会话与恢复](web/docs/developer-access.md#初始化与登录)

### .specflow 目录的工作方式

Skill 安装在编码助手的 Skills 目录中。`.specflow/` 位于**目标代码仓库根目录**，由助手按需创建和维护。Git 仓库使用 `/.specflow/` 忽略整个目录。这里可能含凭据、需求原文和未提交的草稿，请勿提交或分享。

```text
.specflow/
├── config.json          平台 origin、个人授权 token 和可选的机器人 webhookUrl
├── project-map.md       仓库模块、代码入口和验证命令
├── drafts/              业务草稿、下载的资料原稿和待确认的交付文件
├── records/             写入参数、幂等键和未决请求，供中断后核对
├── .transport/          终端请求的临时文件，处理完即清理
└── temp/
    ├── cache/           按需求保存 manifest.json 和采用的 prd/<资料 ID>.json
    ├── coding-rules/    按项目保存带版本和摘要的 AI 引导词 AGENTS.md
    └── dailyrpt/        工时草稿、事项键和结果待确认的请求
```

1. **初始化和登录** 初始化在本地准备配置和项目地图。登录时核对本人和组织，短期访问令牌由宿主保管。普通查询、纯拆解和独立审查不写开发缓存。
2. **开发和复用** 从 Skill 2.3.0 起，整项开发在同一核对节点用[一次同步](web/public/skills/specflow/references/api/sync-requirement.md)核对需求、资料目录、任务摘要和项目引导词。变化的模块整体替换，删除和清空也生效。PRD 按需读取，只有文件身份、修订和本地摘要均匹配才复用。单任务直接用任务详情里的目录核对 PRD。
3. **恢复和更新** 缓存按平台、组织、用户、授权凭据和项目隔离。恢复时先核对未决写入，再在线验证当前来源。2.4.0 按[保存的原文](web/public/skills/specflow/references/cache-digest.md)校验本地摘要，旧格式首次使用时按需重建。开始、恢复、验证前、完成前及收尾核对需求，长时间开发满 10 分钟在下一个操作节点补查。已采用资料时同时核对目录和文件修订。已有等效回读就复用，无后台轮询。失权或无法核实最新数据时，暂停依赖该数据的操作。
4. **退出和清理** `$specflow logout` 移除本地 token，清理短期会话和当前身份可识别的开发缓存，保留草稿和未决记录。远端撤销需在网页操作。手动清缓存请在没有执行中的任务时只清理 `temp/cache/` 和 `temp/coding-rules/`，下次在线重建。**不要直接清空整个 `temp/`**，以免丢失[工时恢复记录](web/public/skills/specflow/references/dailyrpt.md)。

具体规则见[本地认证](web/public/skills/specflow/references/local-auth.md)、[缓存读写](web/public/skills/specflow/references/cache.md)和[中断后继续](web/public/skills/specflow/references/interaction.md#中断后继续)。

### 本地启动

准备 Node.js **22.23.4**、pnpm **10.33.4** 和一个独立的 MySQL 开发数据库。命令在仓库根目录执行。

1. 安装依赖。

   ```sh
   pnpm --dir server install --frozen-lockfile
   pnpm --dir web install --frozen-lockfile
   ```

2. 将 [server/.env.example](server/.env.example) 复制为 `server/.env`，已有配置时编辑现有文件。填入开发库的 `DATABASE_URL`，将 `APP_ORIGIN` 设为浏览器实际访问的地址（默认 `http://127.0.0.1:5173`），分别为 `JWT_ACCESS_SECRET` 和 `CSRF_SECRET` 设置独立的随机密钥。生成 Prisma 客户端并应用迁移。

   ```sh
   pnpm --dir server db:generate
   pnpm --dir server db:migrate:deploy
   ```

3. 首次初始化时，在 `server/.env` 中设置 `PLATFORM_ADMIN_EMAIL`、`PLATFORM_ADMIN_USERNAME` 和 `PLATFORM_ADMIN_PASSWORD`，然后创建平台管理员。

   ```sh
   pnpm --dir server platform:init
   ```

4. 在两个终端分别启动服务。

   ```sh
   # 终端一
   pnpm --dir server start:dev
   ```

   ```sh
   # 终端二
   pnpm --dir web dev
   ```

打开 [Web 工作区](http://127.0.0.1:5173)，使用初始化的管理员账号登录。Vite 默认将 `/api` 转发到本机 `3000` 端口。可通过[就绪探针](http://127.0.0.1:3000/api/health/ready)确认后端能访问数据库。

想在独立演示组织中试用，可按后端文档运行 `seed:demo`。基础文本业务可直接使用，上传私有附件及预览交互稿需要相应的存储与预览配置。[初始化与演示数据](server/README.md#初始化与数据库) · [附件和预览配置](deploy/README.md#七牛与交互稿预览)

## 架构与技术栈

浏览器使用 Web 业务 API，编码助手使用开发者 REST。两条入口复用相同的业务服务，服务端按当前身份、组织和项目权限授权。关键写入使用版本校验、幂等与事务，便于识别并发修改和恢复未知结果。

| 目录                 | 职责                                                                               |
| -------------------- | ---------------------------------------------------------------------------------- |
| [`web/`](web/)       | React、TypeScript、Vite 与 shadcn/ui。承载工作区、前端测试和 SpecFlow Skill 分发。 |
| [`server/`](server/) | NestJS、Fastify、Zod、Prisma 与 MySQL。承载业务服务、OpenAPI 契约和数据库迁移。    |
| [`deploy/`](deploy/) | Docker Compose、Nginx、网关及运维配置。                                            |
| [`docs/`](docs/)     | 产品设计、权限说明和暂缓事项。                                                     |

两应用各自维护 [Web 依赖](web/package.json)、[Server 依赖](server/package.json)与锁文件。私有附件存储使用七牛 Kodo，文件读取由业务权限控制。

## 部署与运行

[部署指南](deploy/README.md)覆盖环境配置、MySQL 8.4、单次迁移、应用副本、Nginx 和备份恢复。Compose 默认在 `127.0.0.1:8080` 提供内部 HTTP 入口，外部网关管理 TLS。升级时先按部署指南应用数据库迁移，再启动使用新结构的应用。配置七牛及交互稿预览后，分别验证上传、读取和预览。

## 开发指南

开始修改前阅读 [AGENTS.md](AGENTS.md)，再进入 [Web 开发与验证](web/README.md)或 [Server 开发与验证](server/README.md)。复用仓库现有模块，按变更选取相关检查。HTTP、真实 MySQL 和浏览器验证的执行方式以所属应用文档为准。

反馈问题时附上复现步骤、预期与实际结果、应用或 Skill 版本。接口报错附失败路径、HTTP 状态、业务码或 `requestId`。提交改动时简述行为变化与实际验证结果。示例、日志和截图应移除令牌、Cookie 等凭据。

### 接口契约

修改 Controller 或 Zod 契约后，从服务端导出 OpenAPI，再同步前端快照与类型。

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

服务端检查比较源码与快照，前端检查比较两份快照和生成类型。修改 Skill API 说明时，按[分发维护](web/docs/developer-access.md#维护与验证边界)同步契约与 ZIP 包。

## 文档导航

| 需要了解     | 入口                                                                            |
| ------------ | ------------------------------------------------------------------------------- |
| 产品与权限   | [产品设计](docs/product-design.md) · [权限体系](docs/permissions.md)            |
| 编码助手接入 | [安装、认证、场景与恢复](web/docs/developer-access.md)                          |
| 业务 UI      | [系统 UI 风格](web/docs/ui-design.md) · [Web 开发规范](web/docs/development.md) |
| 后端开发     | [Server 开发规范](server/docs/development.md) · [OpenAPI](server/openapi.json)  |
| 写入性能     | [写入提速进度](server/docs/development.md#写入提速进度)                         |
| 运维         | [部署、监控与恢复](deploy/README.md)                                            |
| 后续事项     | [暂缓的产品提案](docs/product-backlog.md)                                       |

## 许可

SpecFlow 使用 [MIT 许可证](LICENSE)。
