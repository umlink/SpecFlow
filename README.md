# AIFlow

面向 10–300 人研发团队的私有化、多租户研发协作平台，连接需求、任务、迭代、测试、缺陷与工时，通过 AI 辅助分析、规划、开发和验证。

[快速开始](#快速开始) · [开发指南](#开发指南) · [部署说明](deploy/README.md) · [文档索引](.project-flow/README.md)

## 核心能力

| 领域       | 能力                                                               |
| ---------- | ------------------------------------------------------------------ |
| 项目协作   | 组织与成员管理、项目权限、归档恢复、个人工作台                     |
| 需求与任务 | Markdown 需求、PRD 资料与交互稿预览、任务看板、标签与子任务        |
| 迭代与工时 | 迭代计划、燃尽与速度图、工时周视图、项目统计与估算偏差             |
| 测试与缺陷 | 测试用例、人工 / AI 双通道结果、澄清记录、缺陷修复与人工关闭       |
| AI 辅助    | 资料分析、任务拆解、测试建议、项目周报、风险建议、模型与提示词配置 |
| 编码助手   | SpecFlow REST Skill、需求规划、任务方案与本人工作回写              |
| 协作与治理 | 评论与 @、通知、搜索、私有附件、审计日志、Excel 导出               |

组织与项目访问由服务端实时校验，AI 生成的任务和用例建议经人工确认后写入正式数据。SpecFlow 支持规划、确认导入、开发、验证与交付回写；缺陷标记为“已修复”后，由人工复测并关闭。当前只保留 SpecFlow，MCP 服务已禁用（HTTP 410）；接入方式见[编码助手说明](web/docs/developer-access.md)。

当前实现、剩余工作和验收边界统一见[交付状态](.project-flow/changes/delivery-status-sync.md)与[进度记录](.project-flow/progress.json)。云服务联调、生产 MySQL 8.4、多副本、恢复与容量验收单独记录。

## 技术栈

| 层次           | 技术                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------- |
| 前端           | React 19、TypeScript 5.9、Vite 8、React Router 7、TanStack Query 5、shadcn/ui、Tailwind CSS 4 |
| 后端           | NestJS 12、Fastify 5、TypeScript 6、Prisma 6、Zod 4                                           |
| 数据与外部服务 | MySQL、七牛 Kodo 私有存储、可配置模型服务                                                     |
| 工程与部署     | OpenAPI、Vitest、Playwright、Docker Compose、Nginx                                            |

后端采用模块化单体。前后端分别维护依赖与脚本，由根 Git 仓库统一管理；依赖版本以各应用 `package.json` 和锁文件为准。

```text
KRFlow/
├── web/             # 前端应用
├── server/          # 后端应用与数据库迁移
├── deploy/          # Compose、Nginx 与运维说明
├── .project-flow/   # 规格、交付状态与验证记录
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

修改前阅读 [AGENTS.md](AGENTS.md) 与所属应用的开发规范。需求、接口、权限或状态变化按[简单 SDD](.project-flow/development.md)关联验收条件、实现最小用例并记录实际验证。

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

浏览器、HTTP 与专用 MySQL 测试的环境和执行方法见两应用 README；Mock 验证与真实服务验收分别记录。

## 文档导航

| 内容                         | 入口                                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| 交付范围、剩余工作与验证边界 | [交付状态](.project-flow/changes/delivery-status-sync.md) · [进度记录](.project-flow/progress.json) |
| 产品、设计、架构与技术基线   | [项目文档索引](.project-flow/README.md)                                                             |
| 前端开发                     | [Web README](web/README.md) · [前端规范](web/docs/development.md)                                   |
| 后端开发                     | [Server README](server/README.md) · [后端规范](server/docs/development.md)                          |
| 编码助手接入                 | [SpecFlow REST、令牌与客户端配置](web/docs/developer-access.md)                                     |
| 部署与运维                   | [Compose、HTTPS、探针与备份恢复](deploy/README.md)                                                  |

## 许可

项目包标记为私有，当前未提供项目级开源许可证。
