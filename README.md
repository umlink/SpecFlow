# AIFlow

**面向 10–300 人研发团队的私有化、多租户 AI 研发协作平台。**

围绕需求、任务、迭代与工时建立研发协作闭环，通过 AI 辅助需求拆解、项目周报与风险处置，让团队在保留业务判断和数据控制权的前提下提高协作效率。

[项目定位](#项目定位) · [功能范围](#功能范围) · [技术架构](#技术架构) · [本地开发](#本地开发) · [开发与验证](#开发与验证) · [文档导航](#文档导航)

> **当前阶段：128个后端接口已实现并进行回归，前端登录与个人工作台已接入真实API。** 已实现接口以实际Controller和生成契约为准；跨模块总回归、浏览器、真实云联调及容量/多副本部署验收分别记录，不能将单模块自测视为全部交付完成。部署运行入口见[运行与恢复](deploy/README.md)。

## 项目定位

AIFlow 服务于需要统一研发过程、部署在自有环境并接入可配置 AI 服务的团队。核心协作路径是：

**组织与项目 → 需求 → 任务与看板 → 迭代执行 → 工时与进度 → 风险与周报。**

- **以项目为协作单元**：将需求、任务、讨论、附件和迭代关联起来，减少信息散落。
- **以事实支撑管理**：由服务端计算进度、工时与风险指标，AI 基于授权数据提供解释和建议。
- **以人工确认控制变更**：AI 生成草稿和建议，成员确认后才创建任务或调整业务数据。
- **以租户与项目隔离数据**：分别管理平台身份、组织角色和项目成员资格。

应用与数据库面向本地或内网部署；附件使用七牛云 Kodo 私有空间，AI 使用配置的模型服务，因此完整业务运行需要相应网络连接。

## 功能范围

下表描述已定义的 **v1 产品范围**，具体行为及验收条件以[产品规格](.project-flow/spec.md)为准。

| 领域       | 目标能力                                                   | 对应需求          |
| ---------- | ---------------------------------------------------------- | ----------------- |
| 账号与组织 | 登录、邀请加入、账号恢复、组织切换、组织生命周期与租户隔离 | REQ-001、011      |
| 项目与需求 | 项目成员管理、归档恢复、Markdown 需求、关联任务与变更记录  | REQ-002、003      |
| 任务与迭代 | 任务列表与看板、固定状态流转、迭代计划与关闭、燃尽图       | REQ-004、014      |
| 工时管理   | 工时录入、周视图、项目统计、估算偏差与可配置录入规则       | REQ-017           |
| 日常协作   | 评论与 @、站内通知、个人工作台、授权范围内搜索             | REQ-012、013      |
| AI 辅助    | 需求拆解、项目周报、规则风险识别与 AI 处置建议             | REQ-005、006、007 |
| AI 配置    | 组织级提供商、能力级模型与提示词、默认模板恢复、用量与配额 | REQ-009           |
| 文件与治理 | 私有附件与内嵌图片、仪表盘、审计日志、CSV 导出             | REQ-008、015、016 |
| 部署与运维 | MySQL 持久化、迁移、健康检查、演示数据与多实例部署         | REQ-010           |

### 关键产品边界

- 平台管理员管理组织生命周期和用量元数据，不读取租户业务内容；组织 Owner/Admin 读取项目内容也须显式加入项目。
- 身份、当前成员资格、项目访问、归档条件与状态动作由服务端统一校验；菜单隐藏和旧 JWT 角色不能代替实时授权。
- AI 不自动执行工具或推进业务状态；任务创建须人工确认，进度与工时等权威数值不由模型计算。
- 附件与内嵌图片通过应用鉴权代理访问，不向浏览器暴露七牛私有下载地址。
- 编辑保存需处理版本冲突，保留用户输入并拒绝静默覆盖；跨对象状态与并发约束见[状态场景](.project-flow/state-review.md)。

### 后续路线图

v1.1 保留项目标签、子任务、需求验收标准字段、迭代速度图、附件预览与缩略图、AI 流式输出。具体范围见[产品规格中的路线图](.project-flow/spec.md#v11-路线图不阻塞-v1)。

v1 不包含知识库问答、移动端 App、实时协同编辑、外部 IM 通知、第三方研发平台集成、自定义工作流、工时审批或成本核算。

## 技术架构

目标采用 **React Web + NestJS 模块化单体 + MySQL**，通过无状态应用副本支持横向扩展；首版不引入 Redis、消息队列或微服务。

```mermaid
flowchart LR
    Browser[浏览器 / React Web] --> Gateway[Nginx / 同源入口]
    Gateway --> API[NestJS + Fastify / 多副本]
    API --> DB[(MySQL)]
    API --> Files[七牛 Kodo / 私有附件]
    API --> Model[配置的 AI 模型服务]
```

上图为部署目标，已提供Compose/Nginx配置，实际多副本运行与恢复演练仍待验收。

| 层次           | 当前工程声明 / 目标选型                                                 |
| -------------- | ----------------------------------------------------------------------- |
| 运行时         | Node.js 22 LTS 起；当前 `.nvmrc` 固定 `22.23.4`，pnpm `10.33.4`         |
| 前端基础       | React 19、TypeScript 5.9、Vite 8、React Router 7、TanStack Query 5      |
| UI 与编辑器    | Tailwind CSS 4、shadcn/ui、MDXEditor 3，按页面需要逐步接入              |
| 后端基础       | NestJS 12、Fastify 5、TypeScript 6、Zod 4原生schema、结构化日志                   |
| API 契约       | Controller / Zod → OpenAPI 3.1 → openapi-typescript → openapi-fetch     |
| 数据与后台处理 | Prisma 6 / MySQL数据库任务；生产8.4目标与当前8.0.30-cynos分列                    |
| 质量验证       | ESLint 9、Prettier 3、TypeScript strict、Vitest / RTL、Playwright |
| 部署目标       | Docker Compose、Nginx、MySQL、多个 server 副本                          |

依赖的实际版本以各应用 `package.json` 和锁文件为准；完整选型与兼容性记录见[技术基线](.project-flow/tech-selection.md)及[版本评估](.project-flow/version-compatibility-review.md)。文档中的选型不代表相应模块已经安装或实现。

## 目录结构

```text
WktlineAIFlow/
├── README.md                 # 项目入口与开发导航
├── AGENTS.md                 # 工作区编码与交付约定
├── .project-flow/            # 规格、设计、架构、变更与验证记录
│   ├── spec.md               # 当前产品需求与验收条件
│   ├── design.md             # 页面与交互设计
│   ├── architecture.md       # 模块边界与工程决策
│   ├── data-model.md         # 逻辑数据模型
│   ├── api-contracts.md      # 业务接口设计输入
│   ├── changes/              # 小范围 SDD 变更说明
│   ├── evidence/             # 核对与验证证据
│   └── history/              # 历史规格快照
├── web/                      # 前端应用，独立依赖与脚本
│   ├── src/                  # 页面入口、应用装配与 API 客户端
│   ├── scripts/              # API 类型生成等工程脚本
│   ├── e2e/                  # 浏览器端验证
│   └── docs/                 # 前端开发规范
└── server/                   # 后端应用，独立依赖与脚本
    ├── src/                  # 应用装配、配置、基础设施与业务模块
    ├── test/                 # HTTP / 集成验证
    └── docs/                 # 后端开发规范
```

**仓库布局说明**：原规范描述 `web/`、`server/` 为两个独立 Git 仓库；当前检出的两个目录实际均由根 Git 仓库管理，初始化记录已注明沿用现状。两个应用仍分别安装依赖、执行命令和维护锁文件；根目录没有应用 `package.json`，也不是 pnpm monorepo。

## 本地开发

以下步骤按当前工程声明整理，供初始化完成后的本地开发使用；本次 README 编写仅核对文件与命令，未执行依赖安装、应用启动或运行验收。

### 1. 准备环境

- 使用 `.nvmrc` 指定的 Node.js；`package.json` 声明兼容范围为 `^22.22.1 || ^24.0.0`，切换其他版本仍需验证。
- 准备 pnpm `10.33.4`，与两个应用的 `packageManager` 声明保持一致。
- 当前最小健康检查不依赖 MySQL、七牛或模型凭据；业务功能接入时再按对应规范配置。

在项目根目录核对环境并分别安装依赖：

```powershell
node --version
pnpm --version
pnpm --dir server install
pnpm --dir web install
```

### 2. 配置服务端

首次开发可从示例创建本地配置；已有 `.env` 时保留现有文件：

```powershell
if (-not (Test-Path server/.env)) {
  Copy-Item server/.env.example server/.env
}
```

| 变量        | 默认值        | 用途         |
| ----------- | ------------- | ------------ |
| `NODE_ENV`  | `development` | 运行环境     |
| `HOST`      | `127.0.0.1`   | 服务监听地址 |
| `PORT`      | `3000`        | 服务监听端口 |
| `LOG_LEVEL` | `info`        | 日志级别     |

以上为当前已实现的配置项。数据库、模型与七牛配置按后续实现补充，不将设计文档中的变量视为已接入。真实凭据只在服务端配置，不写入 Git、前端构建变量或日志。

### 3. 导出契约与生成类型

后端导出真实接口定义，前端使用本地快照生成类型；先完成此步骤再构建依赖生成类型的前端：

```powershell
pnpm --dir server openapi:export
Copy-Item server/openapi.json web/openapi.json
pnpm --dir web api:generate
pnpm --dir web api:check
```

生成链对应 `server/src/openapi-export.ts` 与 `web/scripts/generate-api.mjs`。业务接口设计见 `.project-flow/api-contracts.md`，实际运行契约由 Controller 与 DTO 导出；生成文件通过命令更新，不手写接口副本。

### 4. 启动开发服务

在两个终端中分别执行：

```powershell
# 终端一：后端
pnpm --dir server start:dev
```

```powershell
# 终端二：前端
pnpm --dir web dev
```

前端默认地址为 [http://127.0.0.1:5173](http://127.0.0.1:5173)，后端进程探针为 [http://127.0.0.1:3000/api/health/live](http://127.0.0.1:3000/api/health/live)。

`GET /api/health/live` 的预期响应为 `{"status":"ok"}`，仅表示应用进程可响应，不证明数据库、七牛或模型服务就绪。当前最小工程不提供业务登录账号。

### 关键页面 UI 预览

启动前端开发服务后，可从 [工作台预览](http://127.0.0.1:5173/design-preview/workbench) 浏览工作台、项目任务看板、工时周视图和 AI 设置四页。交互、截图与验证记录见 [UI 设计预览说明](docs/prototype/web/README.md)。

预览使用本地演示数据，修改仅保存在当前预览内存中，刷新还原；路由只在开发模式启用，不进入生产包，也不代表业务接口或真实授权已完成。

## 开发与验证

修改前先阅读所属范围的 `AGENTS.md` 和开发规范。采用简单 SDD：**关联需求与验收 → 最小纵向实现 → 按改动验证 → 更新变更记录**。新功能或接口、权限、状态变化在 `.project-flow/changes/` 保留一份简洁说明。

### 常用命令

下列脚本已在对应 `package.json` 中声明；声明存在不等于本次已验证通过。

| 目的            | 前端                                        | 后端                               |
| --------------- | ------------------------------------------- | ---------------------------------- |
| 开发服务        | `pnpm --dir web dev`                        | `pnpm --dir server start:dev`      |
| 代码检查        | `pnpm --dir web lint`                       | `pnpm --dir server lint`           |
| 类型检查        | `pnpm --dir web typecheck`                  | `pnpm --dir server typecheck`      |
| 格式检查        | `pnpm --dir web format:check`               | `pnpm --dir server format:check`   |
| 单元测试        | `pnpm --dir web test`                       | `pnpm --dir server test`           |
| E2E / HTTP 测试 | `pnpm --dir web test:e2e`                   | `pnpm --dir server test:e2e`       |
| 生产构建        | `pnpm --dir web build`                      | `pnpm --dir server build`          |
| API 契约        | `pnpm --dir web api:generate` / `api:check` | `pnpm --dir server openapi:export` |

前端 Playwright 配置会启动前后端进程：运行前先构建后端、准备 Chromium，并释放 `3000` 和 `5173` 端口：

```powershell
pnpm --dir server build
pnpm --dir web exec playwright install chromium
pnpm --dir web test:e2e
```

### 验证原则

- 纯文档变更检查结构、链接与命令对应关系；业务改动运行相应类型、质量、构建和行为检查。
- 权限、状态、工时与并发不变量需要拒绝路径和真实持久化验证，Mock 不能代替数据库验收。
- 文档核对、单元测试、桩服务验证、真实 HTTP、浏览器验收及七牛 / 模型联调分别记录。
- 只报告实际执行的结果；缺少测试环境或外部资源时明确说明限制。

## 文档导航

| 需要了解                     | 阅读入口                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| 产品目标、需求与验收         | [当前产品规格](.project-flow/spec.md)                                                                   |
| 页面布局与交互               | [设计规范](.project-flow/design.md)                                                                     |
| 权限、终态、重开与跨对象约束 | [状态场景审查](.project-flow/state-review.md)                                                           |
| 模块职责、事务与部署设计     | [系统架构](.project-flow/architecture.md)                                                               |
| 表结构、索引与数据约束       | [数据模型](.project-flow/data-model.md)                                                                 |
| 业务 API 设计                | [接口契约](.project-flow/api-contracts.md)                                                              |
| 依赖选型及兼容性             | [技术基线](.project-flow/tech-selection.md) · [版本评估](.project-flow/version-compatibility-review.md) |
| 三项 AI 能力与默认提示词     | [AI 配置规则](.project-flow/ai-prompts.md)                                                              |
| 私有附件与图片访问           | [七牛接入约束](.project-flow/qiniu-integration.md)                                                      |
| 工作流与跨应用契约协作       | [共享开发约定](.project-flow/development.md)                                                            |
| 前端 / 后端编码要求          | [前端规范](web/docs/development.md) · [后端规范](server/docs/development.md)                            |
| 后端接口全集核对             | [API契约及接口清单](.project-flow/evidence/api-inventory.json)                                          |
| 部署运行与恢复               | [Compose、HTTPS、探针和备份恢复](deploy/README.md)                                                      |
| 工程初始化与验证进度         | [初始化变更记录](.project-flow/changes/framework-bootstrap.md)                                          |

当前文档作为实现依据；`history/` 中的内容用于追溯，不替代当前规格。部分阶段文档尚保留初始化前的快照描述，判断工程现状时需结合实际源码、`package.json` 与初始化记录。

## 许可

当前工作区未提供项目级开源许可证，应用包标记为私有；请在明确授权范围内使用。框架模板中的许可说明不代表 AIFlow 项目的许可条款。
