# AIFlow 技术选型确认表

- 修订：tech-selection r3；旧基线见 [历史技术选型](history/tech-selection-before-qiniu.md)
- 来源：SRC-004、SRC-006、SRC-010、SRC-013、SRC-014、SRC-017、SRC-018、SRC-019
- 状态：已确认（2026-10-28）；将写入 architecture.md，并作为 Plan 与验证配置的依据
- 原则：优先成熟、可维护、少运维；不引入 Redis、消息队列、微服务，除非明确需要
- 补充约束（2026-10-28）：用户明确最低支持 Node.js 22 LTS，使用仍受支持的 LTS 版本线；更高版本须已进入 LTS 并完成兼容验证。原 Node 24 LTS 仍可作为推荐。升级候选与具体小版本下限见 [版本兼容性评估](version-compatibility-review.md)，候选尚未替换本表已确认主版本。

## 1. 已确认的技术决策

| 领域 | 决策 | 来源 |
| --- | --- | --- |
| 仓库 | `web/` 与 `server/` 两个独立 Git 仓库，根目录仅放流程文档 | SRC-004、SRC-005 |
| 前端 | React + TypeScript | SRC-004 |
| 后端 | Node.js + NestJS + Fastify | SRC-004、SRC-006 |
| 数据库 | MySQL 8 | SRC-006 |
| UI | shadcn/ui + Tailwind CSS，base 默认色系 | SRC-013 |
| Markdown | 需求与迭代统一 Markdown 编辑器 | SRC-013 |
| 部署 | Docker Compose，MySQL + 多 server 副本 + Nginx | SRC-010 |
| 多租户/多实例 | 租户隔离；服务无状态，共享 MySQL 与七牛云 Kodo 私有附件存储 | SRC-006 |

## 2. 前端选型（已确认）

| 领域 | 推荐 | 备选 | 说明 |
| --- | --- | --- | --- |
| 运行时 | Node.js 24 LTS | Node.js 22 LTS | 最低支持 22 LTS；具体小版本下限按依赖兼容性锁定 |
| 语言 | TypeScript 5.x，strict | — | 前后端统一类型 |
| 包管理 | pnpm 10 | npm 10 | pnpm 节省磁盘、锁文件稳定 |
| 构建 | Vite 8 | — | 用户确认使用 Vite 8；与 React 19 生态匹配 |
| 框架 | React 19 | — | 已确认 React |
| 路由 | React Router 7 | TanStack Router | React Router 资料多、团队上手快 |
| 服务端状态 | TanStack Query 5 | SWR | 缓存、重试、失效、无限滚动 |
| 客户端状态 | Zustand 5 | React Context | 仅存 UI 状态，避免全局滥用 |
| 表单 | React Hook Form 7 + Zod 4 | Formik + Yup | 与 shadcn Form 集成好 |
| 表格 | TanStack Table 8 | AG Grid | shadcn Data Table 基于 TanStack Table |
| 拖拽 | dnd-kit 6 | react-beautiful-dnd | 看板拖拽，维护活跃 |
| 图表 | Recharts 3 | ECharts | shadcn charts 默认 Recharts |
| 图标 | lucide-react | — | shadcn 默认图标库 |
| 提示 | sonner | — | shadcn 推荐 toast |
| 日期 | date-fns 4 + date-fns-tz 3 | Day.js | 时区与本地化 |
| Markdown 渲染 | react-markdown 10 + remark-gfm 4 + rehype-sanitize 6 | marked + DOMPurify | 渲染与 XSS 过滤分离 |
| Markdown 编辑器 | MDXEditor 3（推荐） | Milkdown 7、TipTap 3、textarea+预览 | 见第 4 节对比 |
| HTTP 客户端 | openapi-fetch + openapi-typescript 7 | Axios + 手写类型 | 从 OpenAPI 生成类型，减少漂移 |
| 测试 | Vitest 3 + React Testing Library 16 | Jest + RTL | 与 Vite 同源，速度快 |
| E2E | Playwright 1.5x | Cypress | 跨浏览器、截图与追踪 |

## 3. 后端与数据选型（已确认）

| 领域 | 推荐 | 备选 | 说明 |
| --- | --- | --- | --- |
| 框架 | NestJS 11 + Fastify 5 | Express 适配器 | 已确认 Fastify；性能与生态兼顾 |
| ORM | Prisma 6 | TypeORM、Drizzle | 迁移、类型、可读性平衡 |
| 数据库 | MySQL 8.4 LTS | MySQL 8.0 | 8.4 为 LTS，窗口函数与 JSON 支持完善 |
| 校验 | Zod 4 + nestjs-zod | class-validator | Zod 可前后端共享；不兼容时回退 class-validator |
| API 文档 | @nestjs/swagger 11，OpenAPI 3.1 | 手写 OpenAPI | 生成前端类型与接口文档 |
| 认证 | Argon2id + JWT access 15m + refresh 7d 轮换 | bcrypt + session | refresh 哈希存库，httpOnly Cookie |
| 多租户 | access token 内含 tenantId；切换组织重新签发 | 请求头 tenantId | 避免客户端伪造租户 |
| 后台任务 | MySQL 任务表 + `SELECT ... FOR UPDATE SKIP LOCKED` | BullMQ + Redis | 不引入 Redis，满足多实例幂等 |
| 搜索 | MySQL FULLTEXT ngram + LIKE 兜底 | Meilisearch | 中文搜索可用，零额外组件 |
| 文件 | @fastify/multipart + 七牛云官方 Node.js SDK（qiniu）+ Kodo 私有 Bucket | 后续再评估其他存储，v1 不实现 | 服务端代理上传/鉴权取流；多副本使用相同配置，无附件共享卷 |
| AI | openai Node SDK 5，可配 baseURL | 自研 fetch 封装 | 兼容 OpenAI 协议；超时/重试/用量 |
| 密钥加密 | Node crypto AES-256-GCM + 环境主密钥 | KMS | 私有化部署无需外部 KMS |
| 日志 | pino 9 + nestjs-pino 4 | Winston | 结构化 JSON、requestId |
| 限流/安全 | @fastify/helmet、cors、rate-limit、csrf-protection | 自研中间件 | 登录限流另用数据库计数 |
| ID | UUIDv7 | 自增 ID、CUID2 | 时间有序、不可枚举 |
| 错误格式 | RFC 7807 Problem Details | 自定义 code/message | 前后端统一错误处理 |
| 分页 | 任务/搜索用游标，配置类用 offset | 全 offset | 20 万任务下避免深分页 |
| 测试 | Jest 30 + Supertest 7 + Testcontainers 10 | Vitest + 自建 MySQL | 集成测试用真实 MySQL |
| 代码质量 | ESLint 9 + Prettier 3 + Husky 9 + lint-staged 16 | Biome | 与 Nest/React 生态兼容 |
| CI | GitHub Actions | GitLab CI | 需确认代码托管平台 |
| 部署 | Docker Compose + Nginx 1.27 + MySQL 8.4 + 2 副本 | K8s | 已确认 Compose |

## 4. Markdown 编辑器对比与推荐

| 方案 | 类型 | 优点 | 风险 | 适用判断 |
| --- | --- | --- | --- | --- |
| **MDXEditor 3（推荐）** | React Markdown WYSIWYG，Lexical 内核 | Markdown 原生存储；工具栏、标题/列表/表格/代码块/链接；支持源码模式与插件；React 组件集成直接 | 需要定制 shadcn/Tailwind 样式；禁用 MDX/JSX 以避免执行风险 | v1 最匹配：Markdown 为主、无需实时协同 |
| Milkdown 7 | ProseMirror WYSIWYG Markdown | 插件体系强、编辑体验好、Markdown 原生 | 学习曲线与包体较大；主题定制成本高 | 需要更强编辑器扩展时再考虑 |
| TipTap 3 | 富文本编辑器，Markdown 通过扩展 | 生态最大；未来做实时协同/评论锚点更顺 | 不是 Markdown 原生；Markdown 序列化需额外配置；包体较大 | 若 v2 要做实时协同，可提前选它 |
| CodeMirror 6 | Markdown 源码编辑器 | 轻量、可控、开发者友好 | 非 WYSIWYG，产品/测试用户上手成本高 | 技术文档场景，不适合需求/迭代主编辑器 |
| textarea + react-markdown | 纯文本 + 预览 | 最简单、风险最低 | 无工具栏、无所见即所得 | 兜底方案，不作为主选 |

**推荐结论：MDXEditor 3。** 需求描述、迭代目标/说明统一使用该组件；任务描述与评论复用。存储 Markdown 源文，渲染统一走 `react-markdown + remark-gfm + rehype-sanitize`，禁止原始 HTML 与 JSX 执行。

## 5. 取舍点（均已确认）

| 编号 | 取舍 | 推荐 | 备选 | 影响 |
| --- | --- | --- | --- | --- |
| T-01 | Node 版本 | Node.js 24 LTS（已确认） | Node.js 22 LTS | 运行时与 Docker 基础镜像 |
| T-02 | ORM | Prisma 6 | TypeORM / Drizzle | 迁移方式、类型体验、学习成本 |
| T-03 | MySQL 版本 | 8.4 LTS | 8.0 | 镜像版本、窗口函数/JSON 能力 |
| T-04 | API 校验 | Zod 4 + nestjs-zod | class-validator | 是否共享前后端 schema |
| T-05 | Markdown 编辑器 | MDXEditor 3 | Milkdown / TipTap / textarea | 需求与迭代编辑体验 |
| T-06 | 包管理 | pnpm 10 | npm | 安装速度、锁文件、CI 缓存 |
| T-07 | CI 平台 | GitHub Actions | GitLab CI / 本地脚本 | 流水线配置与凭据 |
| T-08 | 后端测试 | Jest + Supertest + Testcontainers | Vitest + 自建 MySQL | 集成测试真实度与速度 |
| T-09 | 前端测试 | Vitest + RTL + Playwright | Jest + Cypress | 单测与 E2E 体验 |
| T-10 | 搜索 | MySQL FULLTEXT ngram | Meilisearch | 中文搜索效果与额外组件 |
| T-11 | 后台任务 | MySQL 锁任务表 | BullMQ + Redis | 是否引入 Redis |
| T-12 | 附件存储 | 七牛云 Kodo 私有空间 + 官方 Node.js SDK | 本地卷/S3 首期方案由 SRC-018 取代 | 稳定引用、后端鉴权内容读取；需七牛网络与部署配置 |
| T-13 | 认证 | JWT + refresh 轮换 + httpOnly Cookie | Session + Redis | 多实例无状态 |
| T-14 | 代码质量 | ESLint + Prettier + Husky | Biome | 规则生态与团队习惯 |

## 6. 确认结果

- 前端：全部按推荐确认（React 19、Vite 8、TypeScript 5、shadcn/ui + Tailwind 4、TanStack Query、RHF + Zod、TanStack Table、dnd-kit、Recharts、MDXEditor 3、openapi-fetch）。
- 后端与数据：全部按推荐确认（Node 24 LTS、NestJS 11 + Fastify 5、Prisma 6、MySQL 8.4 LTS、Zod + nestjs-zod、Swagger/OpenAPI、Argon2id + JWT、pino、MySQL 任务表、FULLTEXT ngram、七牛云 Kodo 私有空间与官方 Node.js SDK）。
- 工程化：全部按推荐确认（pnpm 10、Jest/Supertest/Testcontainers、Vitest/RTL/Playwright、GitHub Actions、ESLint/Prettier/Husky、Docker Compose）。
- Markdown 编辑器：MDXEditor 3。
- v1.1：仅保留 V11-02、V11-06、V11-07、V11-13、V11-14、V11-15；其余候选移除。

确认日期：2026-10-28。SRC-018 本轮更新 T-12，其他选型保留；实现版本与依赖兼容性在工程初始化时验证。下一步架构基于 spec r11 / design r5，不将文档选型等同为真实接入完成。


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

[后端工具评估 r3](backend-tooling.md) 补齐站内通知同事务提交、MySQL 任务执行到期回收、AI 单次尝试/总预算与回查终态、文件分类检测；保留已选技术栈，不全局修改事务隔离级别，不新增 Redis/FastAPI/消息队列。`file-type`、`@nestjs/schedule` 随对应实际用例安装并验证兼容，`csv-stringify` 可选。

[结构评审](data-model-review.md) 的缺口已收口至 [data-model r4](data-model.md)、[architecture r3](architecture.md) 及 [API契约 r3](api-contracts.md)，保持三项 AI 能力与现有首版范围。当前是逻辑设计与契约文档，尚未生成 Prisma schema/OpenAPI/迁移或通过真实数据库验证；执行结果见 [结构文档核对](evidence/data-model-refinement-validation.json)。

## 11. 版本兼容性评估（2026-10-28）

[版本兼容性评估 r1](version-compatibility-review.md) 归档本轮官方文档与 npm 发布元数据核对：最低支持 Node.js 22 LTS 时可同主版本更新的依赖、跨主版本成组候选、TypeScript/NestJS/Swagger/ESLint 的支持边界、部署环境候选及初始化验证顺序。

现阶段建议保留 TypeScript 5.9、NestJS 11、Swagger 11 和前端 ESLint 9；Prisma 7 在 MySQL 接入验证后再确定。其他跨主版本候选也须在正式采纳时同步本表及受影响规范，不能把本次分析归档视为已升级或已通过构建/联调。
