# AIFlow

面向 10–300 人研发团队的私有化、多租户研发协作平台，连接需求、任务、迭代、测试、缺陷与工时，通过 AI 辅助分析、规划、开发和验证。

[快速开始](#快速开始) · [开发指南](#开发指南) · [部署说明](deploy/README.md) · [文档导航](#文档导航)

## 核心能力

| 领域       | 能力                                                                    |
| ---------- | ----------------------------------------------------------------------- |
| 项目协作   | 组织与成员管理、项目权限、归档恢复、个人工作台                          |
| 需求与任务 | 富文本需求与验收标准、PRD 资料与交互稿预览、任务列表/看板、标签与子任务 |
| 迭代与工时 | 迭代计划与燃尽图、工时周视图、项目统计与估算偏差                        |
| 测试与缺陷 | 测试用例、人工测试、澄清记录、缺陷修复与人工复测关闭                    |
| AI 辅助    | 资料分析、任务拆解、测试建议、项目周报、风险建议、模型与提示词配置      |
| 编码助手   | SpecFlow REST Skill、需求规划、任务方案与本人工作回写                   |
| 协作与治理 | 评论与 @、通知、搜索、私有附件、审计日志、Excel 导出                    |

组织与项目访问由服务端实时校验，AI 生成的任务和用例建议经人工确认后写入正式数据。SpecFlow 支持需求编写、规划、确认导入、开发、验证与交付回写；缺陷标记为“已修复”后，由人工复测并关闭。当前只分发 SpecFlow REST Skill，MCP 服务已禁用（HTTP 410），原 MCP 的 AI 测试执行入口也已停用；接入方式见[编码助手说明](web/docs/developer-access.md)。

能力说明基于当前源码与现存文档，不代表目标环境已完成验收。真实模型/七牛联调、生产 MySQL 8.4、多副本、备份恢复与容量需在对应环境单独验证，运行要求见[部署说明](deploy/README.md)。

## 技术栈

| 层次           | 技术                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------- |
| 前端           | React 19、TypeScript 5.9、Vite 8、React Router 7、TanStack Query 5、shadcn/ui、Tailwind CSS 4 |
| 后端           | NestJS 12、Fastify 5、TypeScript 6、Prisma 6、Zod 4                                           |
| 数据与外部服务 | MySQL、七牛 Kodo 私有存储、可配置模型服务                                                     |
| 工程与部署     | OpenAPI、Vitest、Playwright、Docker Compose、Nginx                                            |

后端采用模块化单体。前后端分别维护依赖与脚本，由根 Git 仓库统一管理；依赖版本以各应用 `package.json` 和锁文件为准。

```text
WktlineAIFlow/
├── web/             # 前端应用
├── server/          # 后端应用与数据库迁移
├── deploy/          # Compose、Nginx 与运维说明
├── docs/            # 设计预览等补充文档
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

## 开发指南

修改前阅读 [AGENTS.md](AGENTS.md) 与所属应用的开发规范。按用户需求、现有实现和有效文档直接开发，明确本次范围、完成必要验证并说明实际限制；项目已移除 `.project-flow/`，后续不再使用简单 SDD 与跨仓约定或其阶段产物。

纯文档检查内容、链接与格式；样式微调和单点修复只做针对性检查。新功能、接口/权限/状态/数据模型或跨应用变更执行受影响应用的完整检查，并补充相应用例验证。以下为常用命令，具体选择见 [AGENTS.md](AGENTS.md#验证范围)。

| 检查     | 前端                          | 后端                             |
| -------- | ----------------------------- | -------------------------------- |
| 代码规范 | `pnpm --dir web lint`         | `pnpm --dir server lint`         |
| 类型检查 | `pnpm --dir web typecheck`    | `pnpm --dir server typecheck`    |
| 格式检查 | `pnpm --dir web format:check` | `pnpm --dir server format:check` |
| 单元测试 | `pnpm --dir web test`         | `pnpm --dir server test`         |
| 生产构建 | `pnpm --dir web build`        | `pnpm --dir server build`        |

接口由后端 Controller / Zod 导出 OpenAPI，前端据此生成类型。修改接口后同步契约，生成文件通过命令更新：

```sh
pnpm --dir server openapi:export
cp server/openapi.json web/openapi.json
pnpm --dir web api:generate
pnpm --dir web api:check
```

PowerShell 复制快照可使用 `Copy-Item server/openapi.json web/openapi.json`。

浏览器、HTTP 与专用 MySQL 测试的环境和执行方法见两应用 README；Mock 验证与真实服务验收分别记录。

## 文档导航

| 内容           | 入口                                                                                    |
| -------------- | --------------------------------------------------------------------------------------- |
| 产品设计       | [产品定位、业务流程、功能与交互边界](docs/product-design.md)                            |
| 工作区开发约定 | [根 AGENTS.md](AGENTS.md) · [Web 约定](web/AGENTS.md) · [Server 约定](server/AGENTS.md) |
| 前端开发       | [Web README](web/README.md) · [前端规范](web/docs/development.md)                       |
| 后端开发       | [Server README](server/README.md) · [后端规范](server/docs/development.md)              |
| 系统 UI 风格   | [配色、组件与任务工作区交互](web/docs/ui-design.md)                                     |
| 编码助手接入   | [SpecFlow REST、令牌与客户端配置](web/docs/developer-access.md)                         |
| 部署与运维     | [Compose、HTTPS、探针与备份恢复](deploy/README.md)                                      |

## 许可

项目包标记为私有，当前未提供项目级开源许可证。
