# AIFlow

**AI 驱动的私有化研发协作平台**

AIFlow 将需求、PRD、任务、迭代、测试、缺陷与工时纳入统一工作空间，为产品、研发、测试与项目管理提供可追溯的协作链路。平台集成 AI 需求助手与 SpecFlow 编码助手接入，让需求分析、任务规划和研发执行共享业务上下文，并保留人工确认与交付验证。

支持私有化部署、多组织隔离和项目级访问控制，适用于企业内部研发协作、跨项目工作管理与 AI 辅助研发场景。

[核心能力](#核心能力) · [AI 与 SpecFlow](#ai-与-specflow) · [架构与技术栈](#架构与技术栈) · [快速开始](#快速开始) · [部署说明](deploy/README.md) · [文档导航](#文档导航)

## 项目特点

- **贯通研发过程**：关联需求、资料、任务、测试依据、缺陷及工时，保留状态变化与交付记录。
- **围绕实际工作协作**：个人工作台聚合待办，项目列表与看板承接执行，概览集中呈现负载、延期与阻塞。
- **AI 进入业务上下文**：基于需求、验收标准与选用资料开展讨论、拆解与建议，确认后再形成正式任务或用例。
- **连接编码助手**：通过 SpecFlow REST Skill 在目标仓库执行授权工作，将方案、验证结果与交付证据回写平台。
- **自主部署与治理**：应用、数据库和模型接入按环境配置，组织权限、私有附件与审计由服务端统一控制。

## 核心能力

| 模块       | 主要能力                                                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 组织与项目 | 多组织切换、成员邀请与角色管理、项目访问控制、负责人交接、归档与恢复                                                                |
| 个人工作台 | 聚合本人任务、需求、缺陷和最近动态，按工作分组定位待办，跨项目打开任务详情                                                          |
| 项目概览   | 项目基础信息、需求/迭代/任务/成员数量、累计投入工时、成员负载、迭代延期率、阻塞与逾期任务；支持时间、迭代、负责人及「仅看我的」筛选 |
| 需求与资料 | 需求优先级与状态、负责人和迭代安排、富文本概述与验收标准、PRD Markdown、单文件 HTML 交互稿、关联任务及附件                          |
| 任务执行   | 列表与看板、标签和子任务、负责人分派、截止日期、工时估算、独立技术方案、状态流转与完成记录                                          |
| 迭代管理   | 迭代规划、任务范围、启动与关闭、燃尽图、关闭快照及历史复盘                                                                          |
| 测试管理   | 测试用例维护、AI 用例建议、单条测试状态与快捷编辑，失败时打开缺陷表单，支持关联多个缺陷                                             |
| 缺陷管理   | 复现资料、分派与处理、修复证据、人工复测、关闭及重开，连接开发与测试协作                                                            |
| 工时管理   | 个人跨项目工时周视图、工时记录、项目汇总、任务累计投入和估算偏差                                                                    |
| 风险与周报 | 项目规则风险、AI 风险建议、项目周报生成与历史报告查阅                                                                               |
| 内容与协作 | 评论与 @ 提及、通知、全局搜索、私有附件和 Excel 导出；统一阅读富文本与 Markdown，支持表格、代码、Mermaid 图表与数学公式             |
| AI 管理    | 按能力配置模型服务、模型参数、上下文与输出预算、提示词模板、连接测试及用量统计                                                      |

项目概览按模块独立加载、分页与刷新。时间筛选限定延期统计的截止日期；数量、负载及问题列表反映当前范围，累计工时保留有效历史投入，取消项按概览统计口径排除。

完整功能结构与业务边界见[产品设计文档](docs/product-design.md)。

## AI 与 SpecFlow

### 平台内 AI 助手

需求助手支持围绕需求概述、验收标准、PRD 及选用参考资料开展多轮讨论，提供流式回复、逐字展示、历史会话恢复与来源查看。讨论可进一步形成任务草稿，经人工编辑和确认后创建正式任务。

平台还提供需求分析、任务拆解、测试用例生成、项目周报与风险建议。各能力独立配置模型和提示词，记录调用与用量；任务与用例建议经人工确认后写入正式数据。

### SpecFlow 编码助手接入

SpecFlow 以无专用运行脚本的 REST Skill 文档包分发，使用固定请求模板、分步执行约束与错误恢复规则，连接平台业务与本地代码仓库。支持 Windows、macOS 和 Linux，复用宿主 HTTP 工具或系统已有命令；仅加载当前步骤所需的接口说明，约束非必要扫描。

| Skill 入口        | 使用场景                                                                        |
| ----------------- | ------------------------------------------------------------------------------- |
| `specflow`        | 总入口、场景选择、只读状态查询与退出当前项目登录                                |
| `specflow-init`   | 初始化项目 `.specflow/`，配置 Git 忽略并保存 origin/token JSON 到 `config.json` |
| `specflow-login`  | 输入完整 JSON 或复用项目配置，兑换短期会话并核对本人身份                        |
| `specflow-prd`    | 独立创建或更新需求、PRD、模块与单文件高保真 HTML 交互稿                         |
| `specflow-plan`   | 分析需求与已有任务覆盖，规划增量任务，确认后导入                                |
| `specflow-test`   | 从需求生成或直接维护、执行用例，简短回写；逐项确认永久删除                      |
| `specflow-task`   | 读取本人任务、保存技术方案、执行代码修改、验证并确认交付回写                    |
| `specflow-defect` | 复现与修复本人缺陷，验证并回写修复证据，等待人工复测                            |

全部 SpecFlow Skill 遇到语义或逻辑不明确时必须停止并向用户确认；模块、任务和用例清单先展示确认再保存。流程可独立从中间开始，只有用例提供本包永久删除。

这些名称是宿主 Skill 入口，具体调用形式由客户端决定，并非全局 CLI 命令。令牌继承调用者实时组织与项目权限；任务完成不会自动完成需求或迭代，缺陷修复后由人工复测关闭。

安装、授权、跨平台调用与恢复说明见 [SpecFlow 接入文档](web/docs/developer-access.md)。当前接入协议为 REST，历史 `/api/mcp` 入口返回 HTTP 410。

## 架构与技术栈

采用前后端分离与后端模块化单体架构。浏览器工作区和编码助手通过各自认证入口访问业务服务，业务数据统一存储，模型调用和私有附件由服务端管理。

```mermaid
flowchart LR
    Web[Web 工作区] -->|业务 API / SSE| Server[NestJS / Fastify]
    Agent[编码助手 + SpecFlow Skill] -->|开发者 REST API| Server
    Server --> DB[(MySQL / Prisma)]
    Server --> Storage[七牛 Kodo 私有存储]
    Server --> AI[可配置模型服务]
```

| 层次           | 技术                                                               |
| -------------- | ------------------------------------------------------------------ |
| Web 应用       | React 19、TypeScript 5.9、Vite 8、React Router 7、TanStack Query 5 |
| UI 与内容      | shadcn/ui、Base UI、Tailwind CSS 4、TipTap、Mermaid、KaTeX         |
| 服务端         | NestJS 12、Fastify 5、TypeScript 6、Prisma 6、Zod 4                |
| 数据与外部服务 | MySQL、七牛 Kodo 私有存储、可配置模型服务                          |
| 接口与质量     | OpenAPI 契约与类型生成、ESLint、Prettier、Vitest、Playwright       |
| 部署           | Docker Compose、Nginx、数据库迁移、进程与数据库就绪探针            |

### 权限与数据治理

- **分层授权**：区分平台、组织与项目作用域，服务端实时校验账号、成员资格、项目权限及归档状态。
- **一致性与恢复**：关键写入沿用版本校验、幂等请求与原子提交；结果未知时先回查，避免重复创建或覆盖并发修改。
- **内容与附件保护**：富文本和 Markdown 安全渲染，私有附件受访问控制，HTML 交互稿在沙箱 iframe 中隔离预览。
- **操作可追溯**：审计日志、状态历史、迭代快照与交付证据保留业务过程；模型与存储密钥仅在服务端配置。

### 仓库结构

前后端分别维护依赖与脚本，由根 Git 仓库统一管理；依赖版本以各应用 `package.json` 和锁文件为准。

```text
WktlineAIFlow/
├── web/             # Web 应用、前端测试与 SpecFlow Skill 分发
├── server/          # 业务服务、OpenAPI 契约与数据库迁移
├── deploy/          # Compose、Nginx 与运维说明
├── docs/            # 产品设计与交互原型
└── AGENTS.md        # 工作区开发约定
```

## 快速开始

准备 Node.js **22.23.4**（两应用 `.nvmrc`）、pnpm **10.33.4** 和可连接的 MySQL 开发数据库。以下命令均在仓库根目录执行。

### 1. 安装依赖

```sh
pnpm --dir server install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
```

### 2. 配置与初始化

将 [server/.env.example](server/.env.example) 复制为 `server/.env`，已有配置时保留原文件。设置 `DATABASE_URL`、`APP_ORIGIN`，并为 `JWT_ACCESS_SECRET`、`CSRF_SECRET` 配置各自独立的随机密钥。

确认数据库连接指向本地开发库后，生成客户端并应用迁移：

```sh
pnpm --dir server db:generate
pnpm --dir server db:migrate:deploy
```

首次使用时，在 `server/.env` 填写 `PLATFORM_ADMIN_EMAIL`、`PLATFORM_ADMIN_USERNAME` 和 `PLATFORM_ADMIN_PASSWORD`，再执行：

```sh
pnpm --dir server platform:init
```

初始化与演示数据说明见[后端文档](server/README.md#初始化与数据库)。AI、七牛及 HTML 交互稿预览按需配置，分别见[后端说明](server/README.md)与[部署说明](deploy/README.md)。

### 3. 启动服务

在两个终端分别执行：

```sh
# 终端一：后端
pnpm --dir server start:dev
```

```sh
# 终端二：前端
pnpm --dir web dev
```

前端访问 [http://127.0.0.1:5173](http://127.0.0.1:5173)，`/api` 默认代理至本地 `3000` 端口。[进程探针](http://127.0.0.1:3000/api/health/live)检查服务响应，[就绪探针](http://127.0.0.1:3000/api/health/ready)额外检查数据库。

## 部署与运行

仓库提供 Docker Compose、Nginx HTTPS 入口、数据库迁移与应用副本配置，以及数据库、私有对象和密钥的备份恢复说明。AI 与七牛按需启用，未配置时基础文本业务可独立运行；HTML 交互稿预览需要配置预览来源，可复用主站同源，也可使用独立 HTTPS 来源。

部署配置与生产检查见[部署说明](deploy/README.md)。本文按当前源码与文档描述能力；真实模型/存储联调、生产 MySQL 8.4、多副本、备份恢复及容量以目标环境验证结果为准。

## 开发指南

修改前阅读 [AGENTS.md](AGENTS.md) 与所属应用的开发规范。按用户需求、现有实现和有效文档直接开发，明确本次范围、完成必要验证并说明实际限制；项目已移除 `.project-flow/`，后续不再使用简单 SDD 与跨仓约定或其阶段产物。

业务分析须准确可判定，技术设计按风险说明边界与恢复；严禁无必要的过度设计和范围扩写。只针对本次 diff 自审，不要求固定方案模板、报告或新增审批。具体标准见 [业务分析与技术设计](AGENTS.md#业务分析与技术设计)，验收点与实际风险已有充分证据后按 [闭环要求](AGENTS.md#验证范围) 收尾。

默认执行最小充分检查：文档核对内容、链接和格式；代码检查受影响应用类型与改动文件 lint/格式，测试选择直接相关文件或用例。日常页面改动优先用 ego-browser 验收受影响区域与关键交互，不默认叠加浏览器 E2E；高价值流程需要可重复自动回归时按需选少量 E2E，已有充分覆盖的验收点不重复验证。SQL、权限、状态、数据与事务等变化仍保留相关接口/专用数据库测试。行为不变的重构不默认构建或检查契约，也不因跨应用修改而升级为完整检查。具体触发条件见 [AGENTS.md](AGENTS.md#验证范围)，局部命令与完整检查集合见两应用 README。

开发中按需局部检查，同一批改动稳定后统一收尾；后续只重跑受影响的项目，复用其余通过结果。以下为整应用命令索引，按改动选择，完整集合仅用于发布前或用户明确要求时。

| 检查     | 前端                          | 后端                             |
| -------- | ----------------------------- | -------------------------------- |
| 代码规范 | `pnpm --dir web lint`         | `pnpm --dir server lint`         |
| 类型检查 | `pnpm --dir web typecheck`    | `pnpm --dir server typecheck`    |
| 格式检查 | `pnpm --dir web format:check` | `pnpm --dir server format:check` |
| 单元测试 | `pnpm --dir web test`         | `pnpm --dir server test`         |
| 生产构建 | `pnpm --dir web build`        | `pnpm --dir server build`        |

### 接口契约

接口由后端 Controller / Zod 导出 OpenAPI，前端据此生成类型。接口路径、请求/响应结构、校验规则、HTTP 元信息或契约生成逻辑变化时同步检查；普通 Service 或组件内部重构且契约不变时无需默认执行。以下命令在仓库根目录执行；修改接口后同步契约，生成文件通过命令更新：

```sh
pnpm --dir server openapi:export
cp server/openapi.json web/openapi.json
pnpm --dir web api:generate
pnpm --dir web api:check
```

PowerShell 复制快照可使用 `Copy-Item server/openapi.json web/openapi.json`。

只检查契约是否过期时执行：

```sh
pnpm --dir server openapi:check
pnpm --dir web api:check
```

`openapi:check` 比较后端源码导出的契约与服务端快照；`api:check` 比较前后端快照，并检查生成类型。仅执行前端检查不能发现两份快照同时落后于后端源码。修改契约时执行第一组导出/同步命令；只核对现状时执行第二组，不把两组串成固定清单。两种服务端命令均包含构建，同一源码状态不另跑 `server build`；已完成导出、同步与生成检查后不立即重复同状态只读检查。不跳过构建直接使用旧 `dist` 检查当前源码。应用与测试类型的覆盖区别见两应用 README，不默认补齐所有检查命令。

浏览器、HTTP 与专用 MySQL 测试的环境和执行方法见两应用 README；Mock 验证与真实服务验收分别记录。

## 文档导航

| 内容           | 入口                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| 产品设计       | [产品定位、业务流程、功能与交互边界](docs/product-design.md)                            |
| 权限体系       | [权限速览、规则依据与变更约定](docs/permissions.md)                                     |
| 工作区开发约定 | [根 AGENTS.md](AGENTS.md) · [Web 约定](web/AGENTS.md) · [Server 约定](server/AGENTS.md) |
| 前端开发       | [Web README](web/README.md) · [前端规范](web/docs/development.md)                       |
| 后端开发       | [Server README](server/README.md) · [后端规范](server/docs/development.md)              |
| 系统 UI 风格   | [配色、组件与任务工作区交互](web/docs/ui-design.md)                                     |
| 编码助手接入   | [SpecFlow REST、令牌与客户端配置](web/docs/developer-access.md)                         |
| 部署与运维     | [Compose、HTTPS、探针与备份恢复](deploy/README.md)                                      |

## 许可

项目包标记为私有，当前未提供项目级开源许可证。
