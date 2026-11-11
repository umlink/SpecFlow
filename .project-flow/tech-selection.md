# AIFlow 技术选型确认表

> 当前实现说明（2026-11-06）：历史 MDXEditor 3 与 @uiw/react-md-editor 4 选型均已由用户后续确认的 TipTap 3.33.0 通用编辑器替代，见[TipTap 迁移](changes/markdown-editor-tiptap.md)；旧[编辑器增量](changes/markdown-editor-upgrade.md)保留为历史。本文早期“尚未实施”描述保留当轮范围；当前依赖、模块与验收状态见[交付状态](changes/delivery-status-sync.md)，安装版本以两应用 package/lockfile 为准。 富文本正文现按用户确认采用版本化 Tiptap JSON 主存储，服务端由同版本 MIT 核心扩展派生 Markdown，覆盖本文历史“Markdown 主存储”结论；AI 流式输出及旧数据仍兼容 Markdown，具体契约见 web/docs/ui-design.md 的富文本章节。

- 修订：tech-selection r5；同步 spec r14 / design r6 的文档基线引用；初始化前见 [技术基线快照](history/tech-selection-before-framework-bootstrap.md)
- 来源：SRC-004、SRC-006、SRC-010、SRC-013、SRC-014、SRC-017、SRC-018、SRC-019、SRC-023
- 状态：已确认（2026-10-28）；将写入 architecture.md，并作为 Plan 与验证配置的依据
- 原则：优先成熟、可维护、少运维；不引入 Redis、消息队列、微服务，除非明确需要
- 本轮确认（2026-10-28）：最低支持 Node.js 22 LTS；用户要求采用最新 Nest CLI 和配套 Fastify。当前锁定 Node 22.23.4、pnpm 10.33.4、NestJS 12.3.2/Fastify 5.12.7/Swagger 12.0.5、后端 TypeScript 6/Vitest 5；前端保留 TypeScript 5。其他候选见 [版本评估](version-compatibility-review.md)，实施和验证见 [初始化记录](changes/framework-bootstrap.md)。

## 1. 已确认的技术决策

| 领域          | 决策                                                                                             | 来源                       |
| ------------- | ------------------------------------------------------------------------------------------------ | -------------------------- |
| 仓库          | 目标为两个独立仓库；当前 web/server 由根 Git 仓库管理，本轮保留布局；各应用独立 package/lockfile | SRC-004、SRC-005；本轮实查 |
| 前端          | React + TypeScript                                                                               | SRC-004                    |
| 后端          | Node.js + NestJS + Fastify                                                                       | SRC-004、SRC-006           |
| 数据库        | MySQL 8                                                                                          | SRC-006                    |
| UI            | shadcn/ui + Tailwind CSS，base 默认色系                                                          | SRC-013                    |
| Markdown      | 需求与迭代统一 Markdown 编辑器                                                                   | SRC-013                    |
| 部署          | Docker Compose，MySQL + 多 server 副本 + Nginx                                                   | SRC-010                    |
| 多租户/多实例 | 租户隔离；服务无状态，共享 MySQL 与七牛云 Kodo 私有附件存储                                      | SRC-006                    |

## 2. 前端选型（已确认）

| 领域            | 推荐                                                 | 备选                                | 说明                                                                                         |
| --------------- | ---------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------- |
| 运行时          | Node.js 22.23.4 LTS（当前固定）                      | 兼容的 Node.js 24 LTS               | 最低支持 22 LTS；开发与 CI 使用 .nvmrc，其他环境须满足完整依赖下限并验证                     |
| 语言            | 前端 TypeScript 5.9，strict                          | —                                   | OpenAPI 生成器声明支持 TS 5；后端独立使用 TS 6，类型通过契约传递                             |
| 包管理          | pnpm 10                                              | npm 10                              | pnpm 节省磁盘、锁文件稳定                                                                    |
| 构建            | Vite 8                                               | —                                   | 用户确认使用 Vite 8；与 React 19 生态匹配                                                    |
| 框架            | React 19                                             | —                                   | 已确认 React                                                                                 |
| 路由            | React Router 7                                       | TanStack Router                     | React Router 资料多、团队上手快                                                              |
| 服务端状态      | TanStack Query 5                                     | SWR                                 | 缓存、重试、失效、无限滚动                                                                   |
| 客户端状态      | Zustand 5                                            | React Context                       | 仅存 UI 状态，避免全局滥用                                                                   |
| 表单            | React Hook Form 7 + Zod 4                            | Formik + Yup                        | 与 shadcn Form 集成好                                                                        |
| 表格            | TanStack Table 8                                     | AG Grid                             | shadcn Data Table 基于 TanStack Table                                                        |
| 虚拟列表        | TanStack Virtual 3 / @tanstack/react-virtual         | —                                   | SRC-026明确要求；任务表格/看板列必须实现，配合服务端游标；首个业务列表用例安装并锁定兼容版本 |
| 拖拽            | dnd-kit 6（@dnd-kit/core 6.3.1）                     | react-beautiful-dnd                 | 正式看板已安装并锁定所选主版本；不依官网新主版本升级                                         |
| 图表            | Recharts 3                                           | ECharts                             | shadcn charts 默认 Recharts                                                                  |
| 图标            | lucide-react                                         | —                                   | shadcn 默认图标库                                                                            |
| 提示            | sonner                                               | —                                   | shadcn 推荐 toast                                                                            |
| 日期            | date-fns 4 + date-fns-tz 3                           | Day.js                              | 时区与本地化                                                                                 |
| Markdown 渲染   | react-markdown 10 + remark-gfm 4 + rehype-sanitize 6 | marked + DOMPurify                  | 渲染与 XSS 过滤分离                                                                          |
| Markdown 编辑器 | MDXEditor 3（推荐）                                  | Milkdown 7、TipTap 3、textarea+预览 | 见第 4 节对比                                                                                |
| HTTP 客户端     | openapi-fetch + openapi-typescript 7                 | Axios + 手写类型                    | 从 OpenAPI 生成类型，减少漂移                                                                |
| 测试            | Vitest 5 + React Testing Library 16                  | Jest + RTL                          | 明确支持 Vite 8，已建立实际测试脚本                                                          |
| E2E             | Playwright 1.64.1                                    | Cypress                             | 跨浏览器、截图与追踪                                                                         |

## 3. 后端与数据选型（已确认）

| 领域      | 推荐                                                                      | 备选                              | 说明                                                                     |
| --------- | ------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------ |
| 框架      | NestJS 12.3.2 + Fastify 5.12.7                                            | Express 适配器                    | 最新 CLI 本次解析为 12.0.11；Fastify 与平台适配器配套                    |
| ORM       | Prisma 6                                                                  | TypeORM、Drizzle                  | 迁移、类型、可读性平衡                                                   |
| 数据库    | MySQL 8.4 LTS                                                             | MySQL 8.0                         | 8.4 为 LTS，窗口函数与 JSON 支持完善                                     |
| 校验      | Zod 4 + NestJS 12 原生 Standard Schema                                    | class-validator                   | 输入/输出校验及 Swagger 同源，移除旧 nestjs-zod                          |
| API 文档  | @nestjs/swagger 12.0.5，OpenAPI 3.1                                       | 手写 OpenAPI                      | 框架最小契约已导出并生成前端类型                                         |
| 认证      | Argon2id + JWT access 15m + refresh 7d 轮换                               | bcrypt + session                  | refresh 哈希存库，httpOnly Cookie                                        |
| 多租户    | access token 内含 tenantId；切换组织重新签发                              | 请求头 tenantId                   | 避免客户端伪造租户                                                       |
| 后台任务  | MySQL 任务表 + `SELECT ... FOR UPDATE SKIP LOCKED`                        | BullMQ + Redis                    | 不引入 Redis，满足多实例幂等                                             |
| 搜索      | MySQL FULLTEXT ngram + LIKE 兜底                                          | Meilisearch                       | 中文搜索可用，零额外组件                                                 |
| 文件      | @fastify/multipart + 七牛云官方 Node.js SDK（qiniu）+ Kodo 私有 Bucket    | 后续再评估其他存储，v1 不实现     | 服务端代理上传/鉴权取流；多副本使用相同配置，无附件共享卷                |
| AI        | openai Node SDK 5，可配 baseURL                                           | 自研 fetch 封装                   | 兼容 OpenAI 协议；超时/重试/用量                                         |
| 密钥加密  | Node crypto AES-256-GCM + 环境主密钥                                      | KMS                               | 私有化部署无需外部 KMS                                                   |
| 日志      | pino 10 + pino-http 11 + nestjs-pino 5                                    | Winston                           | 配套支持 Nest 12，结构化 JSON、requestId 与脱敏                          |
| 限流/安全 | @fastify/helmet、cors、rate-limit、csrf-protection                        | 自研中间件                        | 登录限流另用数据库计数                                                   |
| ID        | UUIDv7                                                                    | 自增 ID、CUID2                    | 时间有序、不可枚举                                                       |
| 响应格式  | 统一 `{code,data,message,success,requestId}` 外壳，错误保留真实 HTTP 状态 | 裸对象 / RFC 7807 Problem Details | 成功与失败同一结构，数字业务码集中映射                                   |
| 分页      | 任务/搜索用游标，配置类用 offset                                          | 全 offset                         | 20 万任务下避免深分页                                                    |
| 测试      | CLI 默认 ESM/Vitest 5 + Fastify inject；持久化时再接 MySQL 容器           | 自建 MySQL                        | 保留 Node 22 LTS 支持，不受 Jest 加载 Nest 12 ESM 要求 Node 24.9+ 的限制 |
| 代码质量  | 前端 ESLint 9 / 后端 ESLint 10 + Prettier 3；提交钩子随策略建立           | Biome                             | 后端沿项目 ESLint 规范调整 CLI 默认 Oxlint；前端保留 a11y 插件兼容版本   |
| CI        | GitHub Actions                                                            | GitLab CI                         | 需确认代码托管平台                                                       |
| 部署      | Docker Compose + Nginx 1.27 + MySQL 8.4 + 2 副本                          | K8s                               | 已确认 Compose                                                           |

## 4. Markdown 编辑器对比与推荐

| 方案                      | 类型                                 | 优点                                                                                          | 风险                                                       | 适用判断                               |
| ------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------- |
| **MDXEditor 3（推荐）**   | React Markdown WYSIWYG，Lexical 内核 | Markdown 原生存储；工具栏、标题/列表/表格/代码块/链接；支持源码模式与插件；React 组件集成直接 | 需要定制 shadcn/Tailwind 样式；禁用 MDX/JSX 以避免执行风险 | v1 最匹配：Markdown 为主、无需实时协同 |
| Milkdown 7                | ProseMirror WYSIWYG Markdown         | 插件体系强、编辑体验好、Markdown 原生                                                         | 学习曲线与包体较大；主题定制成本高                         | 需要更强编辑器扩展时再考虑             |
| TipTap 3                  | 富文本编辑器，Markdown 通过扩展      | 生态最大；未来做实时协同/评论锚点更顺                                                         | 不是 Markdown 原生；Markdown 序列化需额外配置；包体较大    | 若 v2 要做实时协同，可提前选它         |
| CodeMirror 6              | Markdown 源码编辑器                  | 轻量、可控、开发者友好                                                                        | 非 WYSIWYG，产品/测试用户上手成本高                        | 技术文档场景，不适合需求/迭代主编辑器  |
| textarea + react-markdown | 纯文本 + 预览                        | 最简单、风险最低                                                                              | 无工具栏、无所见即所得                                     | 兜底方案，不作为主选                   |

**推荐结论：MDXEditor 3。** 需求描述、迭代目标/说明统一使用该组件；任务描述与评论复用。存储 Markdown 源文，渲染统一走 `react-markdown + remark-gfm + rehype-sanitize`，禁止原始 HTML 与 JSX 执行。

## 5. 取舍点（均已确认）

| 编号 | 取舍            | 推荐                                              | 备选                              | 影响                                                   |
| ---- | --------------- | ------------------------------------------------- | --------------------------------- | ------------------------------------------------------ |
| T-01 | Node 版本       | 当前 Node.js 22.23.4 LTS，最低支持 22 LTS         | 兼容的 Node.js 24 LTS             | 源码 .nvmrc 与实际依赖下限优先；部署镜像待目标环境验证 |
| T-02 | ORM             | Prisma 6                                          | TypeORM / Drizzle                 | 迁移方式、类型体验、学习成本                           |
| T-03 | MySQL 版本      | 8.4 LTS                                           | 8.0                               | 镜像版本、窗口函数/JSON 能力                           |
| T-04 | API 校验        | Zod 4 + NestJS 12 原生 Standard Schema            | class-validator                   | schema/运行时校验/契约同源                             |
| T-05 | Markdown 编辑器 | MDXEditor 3                                       | Milkdown / TipTap / textarea      | 需求与迭代编辑体验                                     |
| T-06 | 包管理          | pnpm 10                                           | npm                               | 安装速度、锁文件、CI 缓存                              |
| T-07 | CI 平台         | GitHub Actions                                    | GitLab CI / 本地脚本              | 流水线配置与凭据                                       |
| T-08 | 后端测试        | ESM/Vitest + Fastify inject；MySQL 容器随用例接入 | 自建 MySQL                        | 沿 CLI 默认测试工具，保留 Node 22 LTS 支持             |
| T-09 | 前端测试        | Vitest + RTL + Playwright                         | Jest + Cypress                    | 单测与 E2E 体验                                        |
| T-10 | 搜索            | MySQL FULLTEXT ngram                              | Meilisearch                       | 中文搜索效果与额外组件                                 |
| T-11 | 后台任务        | MySQL 锁任务表                                    | BullMQ + Redis                    | 是否引入 Redis                                         |
| T-12 | 附件存储        | 七牛云 Kodo 私有空间 + 官方 Node.js SDK           | 本地卷/S3 首期方案由 SRC-018 取代 | 稳定引用、后端鉴权内容读取；需七牛网络与部署配置       |
| T-13 | 认证            | JWT + refresh 轮换 + httpOnly Cookie              | Session + Redis                   | 多实例无状态                                           |
| T-14 | 代码质量        | ESLint + Prettier + Husky                         | Biome                             | 规则生态与团队习惯                                     |

## 6. 确认结果

- 前端：全部按推荐确认（React 19、Vite 8、TypeScript 5、shadcn/ui + Tailwind 4、TanStack Query、RHF + Zod、TanStack Table、dnd-kit、Recharts、MDXEditor 3、openapi-fetch）。
- 后端与数据：本轮更新为最低 Node 22 LTS、最新 Nest CLI/NestJS 12、配套 Fastify 5、Zod 原生 Standard Schema/Swagger 12；Prisma 6、MySQL 8.4、JWT、MySQL 任务表、FULLTEXT ngram、七牛等后续业务选型保留，尚未实施。
- 工程化：pnpm 10、前后端 Vitest、前端 RTL/Playwright、分应用 ESLint/Prettier；CI、提交钩子、Docker Compose 和数据库容器随实际交付用例建立。
- Markdown 编辑器：MDXEditor 3。
- v1.1：仅保留 V11-02、V11-06、V11-07、V11-13、V11-14、V11-15；其余候选移除。

确认日期：2026-10-28。SRC-018 本轮更新 T-12，其他选型保留；实现版本与依赖兼容性在工程初始化时验证。当前架构基于 spec r14 / design r6，不将文档选型等同为真实接入完成。

## 7. 本轮接入与 AI 配置约束

- 七牛链路及部署输入见 [七牛接入约束](qiniu-integration.md)。前端没有七牛 AK/SK，也不取得存储层签名下载地址；应用后端逐请求验证项目权限再代理内容。
- SDK 不在规格阶段随意固定未经验证版本，工程初始化时选兼容版本并提交 lockfile。v1 使用七牛原生官方 SDK，不增加 S3 兼容实现或前端直传 SDK。
- AI 固定三能力，字段以 [产品设置清单](spec.md#ai-settings) 为准；各能力独立保存模型与业务决策提示词，默认正文见 [AI 决策提示词](ai-prompts.md)。不增加提示词工作流/路由/模板版本系统。
- 只读系统约束、业务模板、当前业务输入分层；变量和输出字段白名单由服务端校验。示例预览只展开虚拟数据，不向模型发请求或读取项目实际数据。

官方依据（2026-10-28 核对）：[Node.js SDK](https://developer.qiniu.com/kodo/1289/nodejs)、[私有资源下载](https://developer.qiniu.com/kodo/1656/download-private)、[访问控制](https://developer-doc.qiniu.com/products/kodo/development-guidelines/management-of-storage-space/1-dev-access-control)。私有签名授权解决存储访问，应用项目成员授权仍由应用后端执行。

## 8. r10 状态与保存约束

- 按产品 B-05/B-09 固定状态表实现动作，不引入通用状态机/自定义工作流。归档业务只读但保留成员权限管理；关闭快照与当前任务归属分离。
- 按 B-10 实现旧内容冲突拒绝、状态命令原子/幂等、在途失权再校验；不做自动合并或编辑锁。
- 周报沿已有报告/调用记录实现请求标识与回查，不加任务中心或外部队列；输入先聚合和校验预算，超限明确拒绝。
- 成员工时筛选与聚合维度都经后端授权；通知接收规则以 B-11 为准，不把所有项目成员当默认接收者。

## 9. 开发规范入口（2026-10-28）

用户要求前后端开发规范、精简 AGENTS.md 与简单 SDD；已落地 [工作区约定](../AGENTS.md)、[前端规范](../web/docs/development.md)、[后端规范](../server/docs/development.md) 和 [共享 SDD/API 约定](development.md)。规范沿用当前技术基线，不改变产品范围；EditorConfig/Prettier 已配置，应用入口、ESLint、质量脚本和生成器随工程初始化落实。官方材料按选定主版本核对，不能据最新页面静默升级。

## 10. 后端工具与结构评审（2026-10-28）

后端工具评估（原 backend-tooling.md，已归档 Git 历史）补齐站内通知同事务提交、MySQL 任务执行到期回收、AI 单次尝试/总预算与回查终态、文件分类检测约束；文件检测约束现内联于 [architecture.md](architecture.md)。保留已选技术栈，不全局修改事务隔离级别，不新增 Redis/FastAPI/消息队列。`file-type`、`@nestjs/schedule` 随对应实际用例安装并验证兼容，`csv-stringify` 可选。

数据模型结构评审（原文档已归档 Git 历史）的缺口已收口至 [data-model r6](data-model.md)、[architecture r6](architecture.md) 及 [API契约 r5](api-contracts.md)，保持三项 AI 能力与现有首版范围。当前是逻辑设计与契约文档，尚未生成业务 Prisma schema/OpenAPI/迁移或通过真实数据库验证（框架存活探针 OpenAPI 已单独生成）；执行结果见 [结构文档核对](evidence/data-model-refinement-validation.json)。

## 11. 版本兼容性评估（2026-10-28）

[版本兼容性记录 r2](version-compatibility-review.md) 记录已安装的新版本组合及实际最小框架检查；原官方文档/npm 元数据候选分析移入历史快照，未采纳候选不覆盖当前 package/lockfile。

用户后续明确使用最新 Nest CLI，已采纳 NestJS 12/Swagger 12/后端 TS 6、原生 Standard Schema/ESM/Vitest；前端 TS 5.9/ESLint 9 保留。该决定取代原评估的 Nest 11 建议。Prisma 7 仍须另行 MySQL 验证，框架通过不代表业务或云服务验收。

## 需求交互稿静态解析（2026-10-30）

拆解增量使用 parse5 8.0.1 作为后端直接依赖，仅做 HTML AST 解析，不执行脚本或联网；原技术栈及模型适配器版本不变。见 [变更](changes/requirement-breakdown-context.md)。

## Excel 导出（2026-10-30）

采用服务端 `exceljs 4.4.0`（固定版本及 lockfile），仅写原生 `.xlsx`；不引入前端工作簿库。参考 [ExcelJS 4.4 文档](https://github.com/exceljs/exceljs/tree/v4.4.0#xlsx)：有界源数据、类型化单元格、分批权限重验，详见 [变更](changes/excel-exports.md)。原可选 CSV 工具不再用于业务导出。

## MCP 只读接入（2026-10-30）

新增固定 @modelcontextprotocol/server 2.4.0、@modelcontextprotocol/node 2.1.2，兼容Node22/Zod4/Nest12/Fastify5；Node transport处理已解析请求体，无跨请求会话，无需新建Express或Fastify应用。前端Checkbox源码复用现有Base UI，无新增前端依赖。见[开发记录](changes/developer-assistant-implementation.md)。

## TC 商用技术选型增量（2026-10-31）

r2仅更新设计，沿当前package/lockfile栈，目标新增运行时npm依赖0。用现有Table/Sheet/Virtual及自有字段比较；新增只读思维导图采用React/CSS/原生SVG连接线与HTML节点，不新增收费或许可不明导图库，不使用Mermaid/elkjs作为该视图实现。双通道/标注用现有Nest/Prisma持久化，无新框架。

实际版本、许可/NOTICE义务及官方依据见[选型](changes/requirement-testing.md#6-技术选型与商用准入)和[本地检查](evidence/requirement-testing-license-inventory.json)。r2没有改变包/锁文件，原清单保留其核对时间。现有buffers0.1.1许可缺口、elkjs EPL-2.0义务、MySQL闭源组合分发和外部服务合同仍未认定通过；不能因导图零新增依赖就宣称全产品闭源分发无条件通过。


## 2026-11-11 需求助手 AI Elements

需求助手采用 shadcn 官方 AI Elements 的 Base UI 组合，保持现有 base-nova / React 19 / Tailwind 4 / @base-ui/react 主版本。按 registry 添加 Message Scroller、Message、Bubble、Trace、Item、Collapsible 与 HoverCard，保留项目原 Button/Separator/InputGroup；新增 @shadcn/react 0.3.1 并维护 Web 锁文件。不引入第二个 Markdown 渲染器、Vercel AI SDK 请求层或新 Agent 框架，继续复用服务端 REST/SSE。详见[实施说明](changes/requirement-ai-entry-unification.md)。
