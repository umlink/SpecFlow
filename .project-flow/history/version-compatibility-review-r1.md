# 技术栈版本兼容性评估

- 修订：version-compatibility-review r1；核对日期：2026-10-28。
- 来源：本轮用户要求“在保证各个技术栈相互兼容的前提下，分析哪些版本可以升级到最新”，最终明确运行时约束为“最低支持 Node.js 22 LTS”。
- 基线：[技术选型 r2](tech-selection.md)、[共享开发约定](development.md)、[前端规范](../web/docs/development.md)、[后端规范](../server/docs/development.md)。
- 状态：保留分析时的版本快照；后续用户授权框架初始化并明确采用最新 Nest CLI，实施版本以 [技术基线](tech-selection.md) 和 [初始化记录](changes/framework-bootstrap.md) 为准。
- 证据层级：官方文档及 npm 发布元数据的静态兼容性核对，不是依赖解析、类型检查、构建、数据库或云服务联调通过。

## 1. 结论与适用边界

可以更新多数依赖，但不能把全部依赖统一设为 `latest`。优先跟进现有主版本内的稳定更新；跨主版本候选按配套关系一起评估。

分析时曾建议保留 TS 5.9、NestJS 11、Swagger 11 和前端 ESLint 9。后续用户明确采用最新 Nest CLI，实施改为 NestJS 12/Swagger 12/后端 TS 6、原生 Standard Schema/ESM/Vitest；前端 TS 5.9/ESLint 9 保留。以下版本表保留分析时建议，不覆盖后续决定；Prisma 7 仍需单独验证。

分析时 web/server 均没有应用 package.json 或 lockfile；后续初始化已建立它们。Git 实查两目录均属于根仓库，本轮沿用现有布局，独立拆仓尚未执行。

本评估不改变 REQ/AC、权限、业务状态、API 契约、数据模型或首版产品范围。用户本轮明确的“最低支持 Node.js 22 LTS”约束优先；其他跨主版本建议不自动覆盖原已确认选型。正式采纳时按 [简单 SDD](development.md) 同步受影响规范和实现。

版本号是核对日快照，后续初始化应重新核对稳定发布、`engines`、`peerDependencies` 和锁文件解析结果；不能依靠 `--force`、忽略 peer 冲突或关闭规则宣称兼容。

## 2. Node.js 约束

用户约束为 **最低支持 Node.js 22 LTS**，使用仍受支持的 LTS 版本线；更高版本须已进入 LTS，并完成依赖兼容验证。原 Node 24 LTS 可以继续作为推荐运行时。最低支持 22 LTS 不等于所有早期 22.x 都满足所选依赖的小版本要求。

| 配套依赖 | 已核对的 Node 要求 | 影响 |
| --- | --- | --- |
| React Router 8.5.1 | >=22.22.0 | 不能使用早期 22.x |
| Testcontainers 12.2.1 | >=22.22 | 真实数据库测试环境也要满足 |
| lint-staged 17.6.0 | >=22.22.1 | 开发机与 CI 的门槛同步 |
| NestJS 12 的 CLI schematics（暂不采纳） | 22.22.3+、24.15+ 或 26+ | 运行框架与代码生成工具的门槛不同 |

当前建议实际固定 **Node 22.23.4 LTS** 或 **24.22.1 LTS**，开发、CI、构建和运行镜像保持一致。若采纳前三项最新依赖，22.x 的交集下限为 22.22.1；若还采用 NestJS 12 CLI，则至少为 22.22.3。

核对时官方版本表仍列 Node 26.12.1 为 Current，尚不满足本评估的 LTS 运行时要求，不能仅凭主版本高于 22 就纳入推荐。`@types/node` 跟随实际选择的运行时主版本，不单独追最新 26.x。

依据：[Node 官方版本表](https://nodejs.org/en/about/previous-releases)、[Node 22.23.4](https://nodejs.org/en/blog/release/v22.23.4)、[Router 升级要求](https://reactrouter.com/upgrading/v7)、[Testcontainers 元数据](https://registry.npmjs.org/testcontainers/12.2.1)、[lint-staged 元数据](https://registry.npmjs.org/lint-staged/17.6.0)、[NestJS 12 迁移指南](https://docs.nestjs.com/migration-guide)。

## 3. 同主版本更新候选

下列版本在核对日未发现与主要选型的声明冲突；仍须通过初始化时的依赖解析和实际验证。

| 技术 | 候选版本 | 配套要求与依据 |
| --- | --- | --- |
| Vite 8 | 8.3.5 | 配套 [@vitejs/plugin-react 6.1.2](https://registry.npmjs.org/@vitejs/plugin-react/6.1.2)，其 peer 范围包含 Vite 8 |
| React 19 | 19.3.1 | [react-dom 19.3.1](https://registry.npmjs.org/react-dom/19.3.1) 同锁；React 类型包使用 19.x |
| Tailwind CSS 4 | 4.3.3 | [@tailwindcss/vite 4.3.3](https://registry.npmjs.org/@tailwindcss/vite/4.3.3) 同锁，支持 Vite 8 |
| TanStack Query 5 | 5.105.0 | [发布元数据](https://registry.npmjs.org/@tanstack/react-query/5.105.0) 声明支持 React 19 |
| Zustand 5 | 5.0.16 | [发布元数据](https://registry.npmjs.org/zustand/5.0.16) 声明支持 React >=18 |
| React Hook Form 7 | 7.91.0 | 可配 [@hookform/resolvers 6.0.2](https://registry.npmjs.org/@hookform/resolvers/6.0.2)，其要求 RHF ^7.55.0 |
| Zod 4 | 4.6.7 | 与 resolver 6.0.2、nestjs-zod 5.5.0 的声明范围相符；[Zod 元数据](https://registry.npmjs.org/zod/4.6.7) |
| Recharts 3 | 3.10.1 | 补齐满足 React 19 范围的 react-is；[发布元数据](https://registry.npmjs.org/recharts/3.10.1) |
| date-fns / date-fns-tz | 4.4.0 / 3.2.0 | [时区包元数据](https://registry.npmjs.org/date-fns-tz/3.2.0) 明确支持 date-fns 4 |
| react-markdown / remark-gfm / rehype-sanitize | 10.1.0 / 4.0.1 / 6.0.0 | 保留原安全渲染链；[React 兼容范围](https://registry.npmjs.org/react-markdown/10.1.0)；禁止原始 HTML/JSX 执行的产品约束继续适用 |
| openapi-typescript 7 | 7.13.0 | [发布元数据](https://registry.npmjs.org/openapi-typescript/7.13.0) 要求 TypeScript ^5.x；openapi-fetch 可采用 0.17.0，0.x 更新仍须核对 API |
| React Testing Library 16 | 16.3.3 | 补齐 @testing-library/dom 10，React/ReactDOM 类型包成套；[发布元数据](https://registry.npmjs.org/@testing-library/react/16.3.3) |
| Playwright | 1.64.1 | [发布元数据](https://registry.npmjs.org/@playwright/test/1.64.1) 要求 Node >=20；测试包与浏览器安装同步 |
| Jest / Supertest | 30.5.2 / 7.3.1 | [ts-jest 29.4.15](https://registry.npmjs.org/ts-jest/29.4.15) 已声明支持 Jest 30，不能仅凭其主版本 29 判定不兼容 |
| qiniu SDK | 7.15.2 | [发布元数据](https://registry.npmjs.org/qiniu/7.15.2) 的 Node 下限满足；私有空间上传/取流仍需真实联调 |
| Prettier / Husky | 3.9.10 / 9.1.7 | 维持现有选型；[Prettier](https://registry.npmjs.org/prettier/3.9.10)、[Husky](https://registry.npmjs.org/husky/9.1.7) |

## 4. 跨主版本更新候选

| 现有基线 | 候选组合 | 判断与必要调整 |
| --- | --- | --- |
| pnpm 10 | pnpm 12.16.1 | 建议采用；官方支持 Windows 和 Node 22/24。当前没有锁文件，切换成本较低；初始化时固定 packageManager 和 CI 安装方式 |
| React Router 7 | React Router 8.5.1 | 建议初始化直接采用；React 19.3.1、Node 22.23.4 满足最低要求。保留 Data Mode，按 v8 API 编写路由、导航阻塞和错误边界 |
| TanStack Table 8 | TanStack Table 9.3.1 | 可采用；React 要求满足，当前 shadcn 官方 Data Table 指南也已使用 v9。按 v9 的 useTable/tableFeatures 写组件，不直接复制 v8 的 useReactTable 示例 |
| MDXEditor 3 | @mdxeditor/editor 4.3.4 | 候选；声明支持 React 19。验证 Markdown 导入/导出、图片引用、表格、源码切换及安全配置后确定 |
| Vitest 3 | Vitest 5.0.5 | 建议采用；明确支持 Vite 8、Node 22.12+。实际需要的 coverage/UI/browser 配套包同锁 5.0.5，不混用不同版本文档 |
| Prisma 6 | prisma / @prisma/client / @prisma/adapter-mariadb 7.10.1 | 条件候选；须一起调整 Client 生成、prisma.config.ts、模块格式及连接池设置，并验证 MySQL 行为后再确定 |
| openai SDK 5 | openai 7.45.1 | 候选；Node 22+、Zod 4 满足声明范围。保留 baseURL 可配置和 maxRetries: 0；验证实际兼容服务商的调用、超时、错误、取消和用量字段 |
| pino 9 + nestjs-pino 4 | pino 10.4.0 + pino-http 11.0.0 + nestjs-pino 5.3.1 | 建议成组采用；声明范围匹配并支持 NestJS 11，验证 requestId、脱敏和错误日志 |
| Testcontainers 10 | testcontainers + @testcontainers/mysql 12.2.1 | 建议成组采用；Node >=22.22，验证目标 Docker 环境中的 MySQL 容器连接与清理 |
| lint-staged 16 | lint-staged 17.6.0 | 建议采用；Node >=22.22.1，核对实际暂存文件检查行为 |

依据：

- [pnpm 官方安装与兼容矩阵](https://pnpm.io/installation)、[12.16.1 发布元数据](https://registry.npmjs.org/pnpm/12.16.1)。核对中 npm latest 端点曾返回 12.15.0，但官方发布列表和精确版本端点已存在 12.16.1；应以明确版本及重新解析结果锁定。
- [React Router 8 升级指南](https://reactrouter.com/upgrading/v7)、[shadcn 官方 Data Table](https://ui.shadcn.com/docs/components/base/data-table)、[MDXEditor 4.3.4 发布说明](https://github.com/mdx-editor/editor/releases/tag/v4.3.4)。
- [Vitest 迁移指南](https://vitest.dev/guide/migration/)、[Vitest 5.0.5 元数据](https://registry.npmjs.org/vitest/5.0.5)。
- [Prisma 7 升级指南](https://docs.prisma.io/docs/guides/upgrade-prisma-orm/v7)、[Prisma 7 MySQL 指南](https://www.prisma.io/docs/v7/prisma-orm/quickstart/mysql)。MySQL 使用 adapter-mariadb 不代表改为 MariaDB 数据库；模块格式须与 Nest 构建/测试一起核对，不直接套用前端 tsconfig。
- [OpenAI Docs 官方 SDK 说明](https://developers.openai.com/api/docs/libraries)、[openai 7.45.1 元数据](https://registry.npmjs.org/openai/7.45.1)。官方 SDK 支持范围不证明任意第三方兼容接口均已联调通过。
- [nestjs-pino 5.3.1 元数据](https://registry.npmjs.org/nestjs-pino/5.3.1)、[pino-http 11.0.0 元数据](https://registry.npmjs.org/pino-http/11.0.0)。

## 5. 保留的版本与明确限制

| 技术 | 核对日最新情况 | 建议保留 | 原因 |
| --- | --- | --- | --- |
| TypeScript | 7.0.2；6.0.3 也已发布 | 5.9.3 | typescript-eslint 当前支持 >=4.8.4 <6.1.0；openapi-typescript 7.13.0 仅声明 TypeScript ^5.x。当前完整工具链不能直接跟进 TS 7；前后端维持 TS 5 可保持基线一致 |
| NestJS | 12.3.2 | core/common/platform-fastify/testing 11.2.8 | nestjs-zod 5.5.0 只声明支持 Nest 10/11；升级 Nest 12 需要另行验证或调整 DTO/校验/契约适配方案 |
| @nestjs/swagger | 12.0.5 | 11.4.7 | 与 NestJS 11、nestjs-zod 5.5.0 配套，不单独升级 Swagger 12 |
| ESLint | 10.13.0 | 前端 9.39.5 | jsx-a11y 6.10.2 的 peer 范围尚未包含 ESLint 10。后端可以独立评估 10，但当前统一规范仍为 9，不随本分析自动切换 |
| Fastify | 5.12.7 | 先沿用 Nest 平台适配器所固定的 5.11.3 | @nestjs/platform-fastify 11.2.8 固定依赖 5.11.3；不独立覆盖为最新版本，避免重复版本及类型差异。并非断言 Fastify 5.12.7 与 Nest 11 必然不兼容 |
| Prisma CLI | latest 端点指向 8.0.0-rc.28，Client 为 7.10.1 | 未采纳 v7 时可保留 6.19.3；v7 候选统一 7.10.1 | latest 标签不保证稳定发布或与 Client 同版，拒绝 CLI RC 与稳定 Client 混装 |

依据：[typescript-eslint 支持范围](https://typescript-eslint.io/users/dependency-versions/)、[openapi-typescript 声明](https://registry.npmjs.org/openapi-typescript/7.13.0)、[nestjs-zod 声明](https://registry.npmjs.org/nestjs-zod/5.5.0)、[jsx-a11y 声明](https://registry.npmjs.org/eslint-plugin-jsx-a11y/6.10.2)、[Nest Fastify 适配器](https://registry.npmjs.org/@nestjs/platform-fastify/11.2.8)、[Prisma CLI](https://registry.npmjs.org/prisma)、[Prisma Client 7.10.1](https://registry.npmjs.org/@prisma/client/7.10.1)。上述发布标签是核对日观测，不能作为后续永久状态。

NestJS 12 并非由于“最低支持 Node.js 22 LTS”本身而被排除。其当前 CLI 使用 TypeScript 6，框架包也改变了模块格式；与现有 nestjs-zod、TS 5 工具链一起升级的范围更大。这里只保留现有链路，不替换成另一套校验架构。

## 6. 部署环境候选

| 技术 | 候选 | 判断 |
| --- | --- | --- |
| Nginx 1.27 | 1.30.6 stable | 建议跟进稳定分支；官方同时列出 1.31.8 mainline。验证 SPA fallback、API 404、上传体积及既定超时配置 |
| MySQL 8.4 LTS | 8.4.13 LTS | 建议同分支更新；9.7.4 LTS 作为后续候选，当前驱动、原生 SQL、FULLTEXT ngram 和锁/并发方案未针对它验证，先保留 8.4 |
| Docker Engine | 29.9.2 | 部署环境候选；取决于目标主机和容器测试，不由 React/Nest 主版本直接决定 |
| Docker Compose | 5.6.1 | 部署环境候选；与目标 Engine 配套验证服务发现、健康检查、双副本和一次性迁移任务 |

依据：[Nginx 官方版本](https://nginx.org/en/download.html)、[MySQL 8.4 发布说明](https://dev.mysql.com/doc/relnotes/mysql/8.4/en/)、[MySQL 9.7 发布说明](https://dev.mysql.com/doc/relnotes/mysql/9.7/en/)、[Docker Engine 29 发布说明](https://docs.docker.com/engine/release-notes/29/)、[Compose 5.6.1 发布说明](https://github.com/docker/compose/releases/tag/v5.6.1)。

## 7. 初始化时的最小验证顺序

1. 确定 Node/pnpm 精确版本与本次实际采纳的主版本变更，核实仓库布局，同步技术基线和受影响开发规范；只安装实际用例需要的依赖。
2. 解析依赖并检查 peer/engines；Node 类型包匹配运行时，React/ReactDOM、Prisma、Vitest 等配套版本一致。Fastify 插件逐个核对其支持矩阵，不因包名相同就采用最新主版本。
3. 建立真实 package scripts，执行 lint、typecheck、format:check、build 和相关测试，再提交各应用 lockfile；不在根目录伪造统一应用工程。
4. 验证 Zod DTO → Nest/Fastify → Swagger/OpenAPI 3.1 → openapi-typescript → openapi-fetch 的最小闭环，包含输入拒绝、响应 schema 和错误契约。
5. Prisma 7 若被采纳，先在空 MySQL 8.4 库迁移并生成 Client，再验证 Decimal、时区、事务、原生 FULLTEXT、SKIP LOCKED、连接池和并发约束。
6. 验证编辑器 Markdown 往返、安全渲染和附件引用，以及路由深链/未保存离页、表格和测试工具的关键行为；随后验证 Compose、模型兼容接口和七牛真实链路。

以上是后续检查要求，均未在本次文档归档中执行。

## 8. 本次归档范围与验证记录

- 新增本评估文档，并在技术选型文档添加“最低支持 Node.js 22 LTS”补充约束与评估入口。
- 保留原技术选型的确认历史；不把候选标为已采纳，不修改应用代码、依赖或锁文件。
- 文档检查：已核对本文与技术选型新增入口的本地相对链接、表格列数及补丁空白问题。
- 未运行应用 lint/typecheck/build/test：当前没有应用 package.json 和可执行 scripts，本次也没有初始化应用。
- 未执行数据库、Docker、七牛或模型调用；不声称运行时兼容或性能验证通过。
