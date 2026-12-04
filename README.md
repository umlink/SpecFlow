<h1 align="center">SpecFlow</h1>

<p align="center"><strong>可自托管的研发协作平台，支持从需求到交付的编码助手工作流。</strong></p>

<p align="center">
  <a href="#specflow-skill-工作流"><img src="docs/assets/readme/specflow-skill.svg" alt="SpecFlow Skill 文档包"></a>
  <a href="#本地启动"><img src="docs/assets/readme/nodejs.svg" alt="Node.js 22.23.4"></a>
  <a href="#本地启动"><img src="docs/assets/readme/pnpm.svg" alt="pnpm 10.33.4"></a>
  <a href="deploy/README.md"><img src="docs/assets/readme/docker-compose.svg" alt="Docker Compose 部署"></a>
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#specflow-skill-工作流">SpecFlow Skill 工作流</a> ·
  <a href="#部署与运行">部署与运行</a> ·
  <a href="#开发指南">开发指南</a> ·
  <a href="#文档导航">文档导航</a>
</p>

产品、开发和测试在同一项目中管理需求、PRD、任务、迭代、用例、缺陷和工时。SpecFlow Skills 让编码助手读取当前需求和采用的资料，在目标代码仓库执行已授权的工作，再把技术方案、验证结果和交付记录写回平台。

## 核心能力

| 场景       | 能力                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 需求与评审 | 管理需求描述、验收标准、Markdown PRD 和 HTML/ZIP 交互稿。在需求详情的验收标准下查看变更，跟踪待明确问题及确认结论。                            |
| 开发与交付 | 按任务列表、看板和迭代组织工作。记录负责人、预估工时、技术方案、实际投入与完成证据。                                                           |
| 测试与缺陷 | 用例关联需求和业务模块，分别登记冒烟与正式测试。支持 Excel/XMind 导入导出、缺陷修复与人工复测。                                                |
| 项目协作   | 在工作台查看个人待办，在项目概览查看负载、延期和阻塞。支持评论、通知、全局搜索和私有附件。项目成员可查看 AI 编程规则，有管理权限的成员可编辑。 |

个人工时支持周表、自然月日历和逐日明细。编码助手在开始或恢复任务开发、缺陷修复时同步当前项目的 AI 编程规则。

完整对象关系与业务规则见[产品设计](docs/product-design.md)。

## 快速开始

已有可访问的 SpecFlow 实例时，可直接进入 [Skill 工作流](#specflow-skill-工作流)。自托管生产环境见 [Docker Compose 部署](deploy/README.md)。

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

## SpecFlow Skill 工作流

Skill 是安装在 Codex、Claude Code 等编码助手中的操作说明和 REST 请求模板。宿主负责模型调用、代码修改和本地验证。SpecFlow 提供业务上下文、权限校验和结果记录。

### 安装、初始化与登录

1. **安装完整包。** 打开工作区内的「SpecFlow Skill 接入教程」，复制页面生成的安装命令，在目标代码仓库根目录执行。下例中的地址换成实际平台地址。按终端提示选择使用的助手，安装后重新加载 Skills。

   ```sh
   npx skills@latest add "https://specflow.example.com/skills/specflow.zip" --skill "*" --copy
   ```

   一键安装使用 Node.js 22.20 或更高版本。也可以[下载完整 Skill 包](web/public/skills/specflow.zip)，将包内全部同级目录一起复制到宿主的 Skills 目录。[安装方式与宿主目录](web/docs/developer-access.md#安装全部独立入口)

2. **创建个人组织授权 Token。** 由组织 Owner 或 Admin 开启「允许 SpecFlow 接入」。在接入页创建 PAT，点击「复制配置」取得包含 `origin` 和 `token` 的完整 JSON。远程实例使用 HTTPS，本机回环地址可以使用 HTTP。
3. **在助手中调用 `specflow-init`。** 用隐藏输入提供完整配置，或按接入文档在目标仓库本地保存配置文件。初始化准备被 Git 忽略的 `.specflow/config.json` 和 `.specflow/project-map.md`。项目地图记录模块入口和验证命令，供后续执行按需定位。
4. **调用 `specflow-login`。** 助手用配置兑换短期会话，成功后可核对登录用户和组织。之后从网页复制业务指令即可继续。网页复制的业务引用只携带对象定位，授权配置通过宿主私有输入或本地文件提供。[认证、会话与恢复](web/docs/developer-access.md#初始化与登录)

```mermaid
sequenceDiagram
    actor User as 使用者
    participant Skill as 编码助手
    participant API as SpecFlow
    User->>API: 创建 PAT 并复制完整配置
    User->>Skill: 私下提供配置，调用 specflow-init
    Note over Skill: 配置 Git 忽略，再保存本地配置和项目地图
    User->>Skill: 调用 specflow-login
    Skill->>API: 使用 PAT 兑换短期会话
    alt 兑换成功
        API-->>Skill: 短期会话
        Skill->>API: 查询本人和当前组织
        API-->>Skill: 返回身份上下文
        Skill-->>User: 核对成功后显示用户与组织
    else 兑换失败
        API-->>Skill: 返回认证错误
        Skill-->>User: 报告失败并停止业务调用
    end
```

### 从需求到交付

已有需求、任务、用例或缺陷时，可以直接从对应页面复制指令，或在助手中指定 Skill 和业务编号。需求拆解与用例生成可并行准备。

```mermaid
flowchart TD
    R["specflow-prd · 澄清需求和验收"]
    R --> P["specflow-plan · 确认清单并导入任务"]
    R --> Q["specflow-test · 确认模块与用例"]
    P --> D["specflow-task · 选择任务，保存或复用方案"]
    D --> V["specflow-review · 对照验收证据"]
    V -->|具备交付条件| C["specflow-task · 回写任务完成"]
    Q --> T["specflow-test · 登记冒烟或正式结果"]
    T -->|发现缺陷| F["specflow-defect · 修复并提交证据"]
    F --> H["网页人工复测并关闭缺陷"]
```

| 入口                                                                | 从哪里开始                                                                                   | 完成后可核对                                                                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`specflow-prd`](web/public/skills/specflow-prd/SKILL.md)           | 用需求编号查看待明确项，或起草、更新需求和资料。                                             | 已确认的内容、待明确项结论和需求详情中的变更记录。                                                       |
| [`specflow-plan`](web/public/skills/specflow-plan/SKILL.md)         | 在需求页复制任务拆解指令。核对已有任务，确认增量与工时。                                     | 导入清单和可执行任务。每项估算 0.5～16 小时，导入后可单选、多选或全选。                                  |
| [`specflow-task`](web/public/skills/specflow-task/SKILL.md)         | 选择本人任务，或在任务详情复制给 AI。                                                        | 当前技术方案、代码验证证据和任务完成记录。先确认方案适用于当前代码和来源，必要验收与复核通过后直接回写。 |
| [`specflow-review`](web/public/skills/specflow-review/SKILL.md)     | 从任务或需求详情复制交付审查指令，或在任务完成前接续。                                       | 逐项列出验收依据、阻断与待核实项，输出交付结论。                                                         |
| [`specflow-dailyrpt`](web/public/skills/specflow-dailyrpt/SKILL.md) | 输入当天目标工时，或提供工作内容、本笔时长及可选任务编号。                                   | 当天已填事项与用时、自动排除项、本次实际新增及回读后的当天合计。                                         |
| [`specflow-test`](web/public/skills/specflow-test/SKILL.md)         | 在测试用例页选中需求，点击「复制用例生成」。执行已有用例时按目标复制正式测试或冒烟自测指令。 | 首次生成用例前确认业务模块，确认用例清单后保存。冒烟和正式结果分别登记。                                 |
| [`specflow-defect`](web/public/skills/specflow-defect/SKILL.md)     | 在本人缺陷详情复制给 AI，核对复现和预期后修复。                                              | 确认后回写修复证据，由网页人工复测。                                                                     |

### 需求澄清闭环

产品可用 `specflow-prd` 加需求编号查看待明确项。只暂停依赖未决规则的工作。

```mermaid
flowchart TD
    A["开发或测试发现不明确的规则"] --> B["核对需求、采用的 PRD 和已有澄清"]
    B --> C{"复核后仍有缺口？"}
    C -->|有，且提出人确认| D["登记待明确项，暂停受影响步骤"]
    C -->|已有明确依据| I["按已确认的规则继续"]
    D --> E["产品确认结论，必要时修订并回读 PRD"]
    E --> F["保存确认说明和需要更新的需求字段"]
    F --> G["查看需求变更记录，继续受影响的工作"]
```

### 任务执行与回写

任务拆解导入后，用户选择执行范围。执行时核对当前任务、采用的资料与目标代码。

```mermaid
flowchart TD
    A["用户选择本人可执行任务"] --> B{"现有方案仍适用？"}
    B -->|是| C["复用当前方案"]
    B -->|缺失、过期或不适用| D["设计并保存方案，核对来源"]
    C --> E["进入或继续进行中"]
    D --> E
    E --> F["开发、验证并复核改动"]
    F --> G{"必要验收通过且来源一致？"}
    G -->|是| H["回写任务完成与检查证据"]
    G -->|否| I["保留进行中，处理差异后重新复核"]
    I -.-> B
```

### 调用示例

这些名称是宿主入口。可在宿主中选择 Skill，也可以像下面这样直接对助手说明目标。将示例编号换成目标需求的实际编号。

```text
用 specflow-prd 查看 DEMO-R-12 的待明确项，只列清单。
用 specflow-plan 拆解 DEMO-R-12，先核对已有任务，展示清单和计划工时。
用 specflow-test 为 DEMO-R-12 补齐用例，先核对业务模块和当前覆盖。
```

[`specflow` 总入口](web/public/skills/specflow/SKILL.md) 还支持查看版本、检查更新、查状态和退出登录。更新时替换完整 Skill 包，保留目标仓库的 `.specflow/` 配置与未决记录。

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
| 写入性能     | [写接口与保存交互提速方案](docs/write-performance-plan.md)                      |
| 运维         | [部署、监控与恢复](deploy/README.md)                                            |
| 后续事项     | [暂缓的产品提案](docs/product-backlog.md)                                       |

## 许可

SpecFlow 使用 [MIT 许可证](LICENSE)。
