# SpecFlow Server

NestJS 12 / Fastify 5 / Prisma 6 / MySQL，使用 TypeScript strict、ESM、Zod 4 和 Vitest；版本以 package.json 和锁文件为准。业务按模块组织，覆盖身份与多租户授权、项目协作、需求/任务/迭代、测试/缺陷、工时、附件与 SpecFlow REST。开发遵循 [根约定](../AGENTS.md) 与 [后端约定](AGENTS.md)。

## 工程配置入口

- 模块与编译：[package.json](package.json)、[tsconfig.json](tsconfig.json)、[tsconfig.build.json](tsconfig.build.json)；ESM `.js` 相对导入、类型与 DI 值导入见 [开发规范](docs/development.md#esm-与编译配置)。
- 请求校验：[Zod 4 错误字段](docs/development.md#zod-4-错误字段)；接口导出与生成按 [根契约流程](../README.md#接口契约)。
- 环境与代理：[环境示例](.env.example)、[部署配置与启动](../deploy/README.md#配置与启动)；测试入口和专用库要求见下文，不在开发规范重复维护命令清单。

## 本地启动

本应用 `.nvmrc` 固定 Node 22.23.4，pnpm 10.33.4；兼容范围以 `package.json` 为准。

```sh
pnpm install --frozen-lockfile
cp .env.example .env
# 编辑.env，配置本机数据库及独立随机JWT/CSRF密钥
pnpm db:generate
pnpm db:migrate:deploy
pnpm start:dev
```

默认127.0.0.1:3000。生产构建使用`pnpm build && pnpm start`；生产要求 DATABASE_URL、认证密钥及与外部访问地址一致的 APP_ORIGIN，支持 HTTP 和 HTTPS。TLS、证书、HTTPS 跳转及 HSTS 由外部网关管理，应用不强制升级协议；认证和 CSRF Cookie 的 Secure 标志跟随 APP_ORIGIN 的协议。可选七牛未配置时文本接口仍可运行；空可选Key不要作为生效环境变量。

- `/api/health/live`：仅进程；不访问数据库或外部服务。
- `/api/health/ready`：真实MySQL SELECT 1；数据库不可达503，不探测七牛。
- 项目编码规则由项目模块存储及校验编辑权限。开发者 REST 支持按已知版本读取规则，命中时只返回版本信息与空正文标识；协议见[规则查询](../web/public/skills/specflow/references/api/get-project-coding-rules.md)。
- 全局认证默认保护业务接口；当前资格在服务端重验。
- 成功与错误统一返回 `{code,data,message,success,requestId,errors?}`，保留真实 HTTP 状态；204、Excel/附件流和健康检查不套壳。Excel 下载中途失败终止连接。
- `TRUST_PROXY_CIDRS=[]`默认不信任转发头；部署仅信任专用Nginx地址，不直接公开server端口。

## 初始化与数据库

启动新版本前依次应用 `20261215000100_project_webhooks` 和 `20261215000200_project_webhook_attempt` 迁移。需求变更和项目归档都会访问机器人表，未启用通知的环境也需要迁移。启用前在服务端设置独立的 `PROJECT_WEBHOOK_KEY`（32 字节随机值，64 位十六进制），所有副本共用同一密钥。未配置时服务仍可启动，项目无法启用或测试机器人。生产配置见[部署说明](../deploy/README.md#配置与启动)。

```sh
pnpm db:validate
pnpm db:check
pnpm db:migrate:status
pnpm platform:init
# 可选：设置DEMO_OWNER_PASSWORD后，显式新增独立演示组织
pnpm seed:demo
```

平台初始化/恢复从环境读取凭据，不在启动时覆盖账号。`seed:demo`仅新增固定演示组织`aiflow-demo`，重复执行不重置密码、角色、项目状态或用户编辑内容；与已有身份/标识冲突时失败，不覆盖真实记录。

数据结构以 [Prisma schema](prisma/schema.prisma) 和 [迁移目录](prisma/migrations) 为准；目标库是否已应用须通过 `db:migrate:status` 核对。迁移保留历史，使用 `migrate deploy` 发布，不对共享环境 reset/db push。生产迁移单独使用 DDL 账号，运行服务使用 DML 账号。数据库连接池示例每副本 10；副本总连接另计迁移和运维余量，以目标环境实际配置为准。

缺陷正文统一使用 `description_md` 和对应的富文本 JSON。`20261124000100_remove_defect_body_fields` 直接删除独立的复现步骤、实际结果、期望结果和环境信息列，并清理对应的富文本键。部署时与新后端、网页和 SpecFlow 3.0.0 同批升级，已删除字段中的旧内容不回填。

`20261124000200_add_defect_category` 新增可空的 `defects.category`。历史记录和省略此字段的旧请求保留 `NULL`；`UNCLASSIFIED` 仅用于筛选空值。执行结构变更后再部署支持缺陷类型的后端。

`20261124000300_add_test_case_smoke_status` 新增测试用例的冒烟状态和说明，已有用例默认待冒烟。先应用迁移，再部署使用新字段的后端、网页和 Skill。

启动新版本前应用待执行迁移，包括需求资料、验收标准、标签/子任务、富文本及编码助手等相关增量；不根据源码存在推断目标库已就绪。HTML 交互稿使用 parse5 静态解析与沙箱 iframe 隔离预览（独立来源或同源），配置见 [部署说明](../deploy/README.md)。

移除迭代附件的迁移须在旧服务停止后执行。迁移删除迭代的独立和正文附件引用，将失去最后引用的文件交给现有后台任务清理，保留其他业务仍在引用的文件与迭代目标正文。

集成测试只允许显式 `TEST_DATABASE_URL` 指向 `krflow_test` 或 `krflow_test_*`，测试只清理各自 fixture。开发/测试库检查与生产 MySQL 8.4 兼容性验证分别执行。

## 验证与契约

按 [根约定](../AGENTS.md#验证范围) 默认只做最小充分检查。以下命令均在 `server/` 执行；根据本次改动选用并替换路径，不将示例整段作为固定清单：

```sh
pnpm typecheck
pnpm exec eslint src/common/utils/exact-hours.ts --max-warnings 0
pnpm exec prettier src/common/utils/exact-hours.ts --check
pnpm test src/common/utils/exact-hours.spec.ts
pnpm test:e2e test/cookie-write.e2e-spec.ts
pnpm test:integration test/tasks.integration-spec.ts -t 'protects task relationship'
```

`test` 只运行 `src/**/*.spec.ts` 单元测试；`test:e2e` 运行 `test/**/*.e2e-spec.ts` HTTP 测试；`test:integration` 运行 `test/**/*.integration-spec.ts`，涉及真实 MySQL。三套入口独立，均可指定文件和 `-t` 用例名称；单元测试能覆盖的局部逻辑优先验证单元测试，HTTP 契约变化选对应 HTTP 测试，SQL、持久化、事务、权限或状态规则变化选对应数据库测试。集成测试须先满足上述专用库约束，默认保留现有串行执行和 fixture 隔离。

ego-browser 页面验收和 Web 浏览器 E2E 不代替服务端的权限及数据校验。涉及权限、数据范围、状态、SQL、数据模型、持久化或事务变化时，仍选择直接相关的接口/专用数据库用例，覆盖实际涉及的允许、拒绝、版本冲突和持久化结果；仅涉及竞态时补针对性并发验证。这里的 `test:e2e` 是 HTTP 测试，不是 Web Playwright 测试；页面已验收不要求再把同一流程用浏览器重跑一遍，相关服务端检查通过后复用结果。

匹配范围与执行配置分别见 [单元配置](vitest.config.ts)、[HTTP 配置](vitest.config.e2e.ts)、[集成配置](vitest.config.integration.ts)。真实数据库用例复用 [专用库校验](test/support/database.ts)；需要完整应用与实时身份校验时，可沿用 [scopedFixture](test/support/scoped-fixture.ts)，按测试需要选择已有 fixture，不另建通用测试框架。

按本次行为及真实风险选择最小证据集。一组真实 HTTP＋专用库用例已证明同一规则的授权、业务结果及持久化时，不再强制追加同规则的服务层 Mock 或浏览器全流程；有独立层次风险再补缺口。稳定后只审查本次 diff，满足 [根闭环要求](../AGENTS.md#验证范围) 即收尾；必要检查缺失如实说明，不能以构建或 Mock 通过替代。

性能基线和诊断产物统一保存在按根约定忽略的 `docs/temp/performance/`，路径相对源码文件定位，不依赖命令工作目录。[容量基线用例](test/performance-baseline.integration-spec.ts) 在显式 `KRFLOW_PERF=1` 时创建目录并生成 `performance-baseline.json`；需要后续脚本继续测量同一合成数据时，另显式设置 `KRFLOW_PERF_RETAIN=1`。`scripts/performance-*.mjs` 与 [搜索测量用例](test/search-performance-probe.integration-spec.ts) 从该目录读取基线并保存结果，缺少基线时须先按原容量流程准备，不回退读取废弃目录。保留数据的清理仍使用 `scripts/performance-fixture.mjs cleanup`。这些容量流程不是日常检查或产物路径清理的默认验证项。

行为不变的函数提取或常量整理不默认运行整套 HTTP/数据库测试；事务、鉴权或幂等流程提取补关键成功/拒绝路径回归。`-t` 缩小用例范围后仍会执行文件的公共准备与清理，应优先选直接相关的文件。

同一批修改稳定后统一收尾。普通 Service 内部重构不默认执行 `build` 或 `openapi:check`，构建与契约检查按根约定触发；只改前端或文档不重跑后端数据库测试。后续有相关代码、依赖、配置或环境变化时，只重跑受影响检查。

`build` 使用 `tsconfig.build.json`，排除测试及测试配置；`typecheck` 使用 `tsconfig.json`，覆盖应用、单元/集成测试和 Vitest 配置。改了测试时不能只用构建代替类型检查；仅应用源码变化且当前构建已覆盖其类型时，不为同一覆盖范围重复检查。数据库用例选择优先看相关文件，减少 `-t` 匹配数仍会运行该文件的公共 fixture；不为提速随意并行数据库测试。已通过检查跨会话复用须有可核验代码基线，否则只重验必要范围。

发布前或用户要求完整检查时执行以下集合：

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm test:e2e
pnpm test:integration
pnpm openapi:check
```

`openapi:check` 已包含生产构建，无需另跑 `build`。完整检查需要专用 MySQL 测试库；环境不满足时记录未执行项，不将单元/HTTP 测试替代数据库验证。

OpenAPI 来自实际 Controller/Zod，不需要连接数据库即可导出或检查；导出、同步前端快照与生成类型统一按 [根 README 的接口契约流程](../README.md#接口契约) 执行。`openapi:check` 检查源码与服务端快照，前端 `api:check` 检查两份快照与类型。真实 MySQL 与并发、七牛桩、外部真实联调、浏览器和容量测试分别记录。

[Compose、网关接入、备份恢复和退出流程](../deploy/README.md) · [开发规范](docs/development.md)

## SpecFlow 编码助手

分析、生成和代码执行由外部宿主提供。平台只提供实时授权的业务读写、来源快照/变更历史、指定修订的 PRD 原文和 HTML 或静态压缩包 原稿下载、入口静态语义；不运行模型或保存聊天与生成草稿。

编码助手仅提供 SpecFlow REST Skill：PAT 兑换短期开发者 JWT，组织开关、当前成员资格及项目权限实时校验。支持需求上下文、当前项目可选迭代查询、创建本人负责的需求及 PRD/HTML 资料、技术方案、确认导入、本人任务回写及本人缺陷修复；版本与幂等机制保留，缺陷标记已修复后由网页人工复测关闭。本人当天工时填报支持带版本的日快照、任务/缺陷编号精确解析和双模式原子提交，复用工时权限、每日上限、来源排除、审计与幂等恢复。安装与操作边界见 [接入说明](../web/docs/developer-access.md)。

历史 MCP 路由与协议执行器已移除。SpecFlow REST 可由宿主执行并回写单条用例；历史幂等键路径保留原值，保证既有 REST 请求可安全重试。

源码、契约导出或局部测试通过不代表生产验收。真实七牛、MySQL 8.4、多副本、备份恢复和容量须在相应环境验证。

SpecFlow 个人组织 Token：每名成员在一个组织内最多一个未撤销且未过期的 Token，创建按成员锁保护并使用 ReadCommitted 避免等待后的旧快照；不同成员、组织独立。列表仅返回可用 Token。DELETE 软撤销并清除明文，保留审计及历史关联，父 Token 校验使既有开发者 JWT 立即不能继续调用。过期或删除后允许重建；已有历史多 Token 不自动撤销。

## 需求业务模块与用例导入导出

需求详情维护业务模块；每需求最多 100 项，名称去除首尾空格后去重。批量新增校验集合版本，SpecFlow 确认保存时同时校验需求/PRD 版本；删除模块和关联用例转为未分类在同一事务内完成。SpecFlow 的模块查询与保存分别使用 `/api/developer/requirements/business-modules/query` 与 `/api/developer/requirements/business-modules`，共享网页业务规则。

手工新建用例必须指定同需求的业务模块，责任人默认创建人且提交时校验有效项目成员。导入兼容空模块列和新导出 XMind 的未分类标记，保存为 null，重复判定包含空模块；不自动创建模块。Excel 公式只读取已保存的标量缓存结果，无结果或错误值按行提示，不执行公式。旧 Excel 非空模块名继续精确匹配，不能从“未分类”文字推断历史身份。测试目的与测试数据已从当前接口、生成及导出中移除，历史数据库列保留；迁移将旧用例责任人补为创建人，旧用例模块保持未分类。

`exports/test-cases.xlsx` 与 `exports/test-cases.xmind` 均需要需求范围，支持业务模块和责任人等列表筛选，逐批读取全部匹配数据；保持实时分批读取语义，非整批数据库快照。XMind 使用本地 `xmind-generator` 生成，不调用 XMind 云服务，原始内容及输出文件均限制 5 MiB，需求根节点统一右向布局。

当前项目下 `POST requirements/:id/test-case-imports?format=xlsx|xmind` 接收 multipart `file` 和幂等键；`GET requirements/:id/test-case-import-template?format=xlsx|xmind` 下载对应模板。导入只新增当前需求的用例，业务模块名称须精确匹配现有模块，责任人留空默认创建人；编码重新分配，执行状态初始化为待执行。按模块和去首尾空格的用例名称判重，包含数据库已有项和文件内重复，重复跳过并计数；不合法项列明原因并跳过，其余合法项落库。数据库写入故障回滚整次导入。结果包含成功、重复、校验失败和总跳过条数。单文件最多 5 MiB、500 条用例，需求有效用例容量沿用 200 条限制。XMind 模板复用右向布局。

部署前执行新增迁移并更新服务及前端；Skill 使用者需更新下载的包。

## 需求内容变化与 Skill 测试分析

SpecFlow 可独立读取当前覆盖，或依据用例来源快照比较需求变更；基线缺失时明确提示，不用当前资料冒充历史。宿主完成分析，清单经确认后通过现有用例接口逐条保存，保留单条版本校验，不承诺整批原子提交。平台保留当前测试状态、来源快照、内容变化提示与个人已看记录。

需求内容与 PRD/交互稿的有效变化在业务事务内记录 revision、来源快照及通知缓冲；历史附件通过内部引用保留。当前或历史资料缺失提示后继续使用可用内容，不伪造比较结果；权限、读取服务或解析错误直接返回。

变化提示的已看记录按用户独立保存。站内通知在最后一次有效变化后静默 15 分钟，由 MySQL Jobs 调度，按当前成员资格、偏好及候选关系过滤，排除本轮全部操作人；现有重试次数耗尽后结束本轮，不再补发，不阻塞新变化。网页及 SpecFlow 新建需求共用首部版本表兜底，后续不自动改写或升版。

升级须备份并同批切换数据库、后端、前端和 SpecFlow 1.1.0 包。移除平台 AI、风险、周报的迁移不可逆清理旧聊天、草稿、模型配置/调用数据、周报及其专用通知、偏好、审计和幂等记录；保留正式需求、任务、用例、资料、来源快照和历史文件。旧服务不能继续连接升级后的库；本地验证仅对新建专用测试库执行，不自动迁移共享开发库。

需求来源写入修复：正文及资料创建、替换、删除事务局部使用 ReadCommitted，保留父行锁、版本检查和原子快照写入，避免 PAT 早期一致性读使快照序号过期。带模块、无用例的需求在原事务清理模块后删除，有用例仍拒绝。缺陷变更需求关联时重验来源用例归属；缺陷附件解除保持 reporter/assignee/manage 授权与父版本检查。

SpecFlow 需求维护：`POST /api/developer/requirements/update` 复用网页需求写入规则，接受 expectedVersion、稳定幂等键和实际变更的名称/优先级/概述/验收，省略字段保留，正文 null 表示清空；不修改负责人、迭代或状态。同键原参重放仍重验访问并返回原快照，不重复递增版本。`POST /api/developer/requirements/resources/replace` 复用原资料替换事务、上传者/管理权限和节点/树版本，保留节点 ID，上传仍独立且非幂等。

SpecFlow 独立维护：开发者 REST 新增本人任务/缺陷新建与字段更新、业务模块重命名及用例查询/新建/更新/执行状态/停用/恢复/永久删除，均复用所属业务服务。用例新建在需求锁内核验需求、PRD、模块来源版本；执行摘要最多 1000 字并随结果保留审计。任务/缺陷字段更新和模块重命名无幂等键，未知结果不自动重试。新增用例永久删除由创建者或项目管理者执行，active/retired 均可；要求项目可写、需求未取消、实时访问及版本匹配，关联任何缺陷则拒绝。与缺陷创建共用用例锁，审计及来源快照保留，无数据库迁移。Skill 必须展示实际清单、差异或删除对象及影响并取得确认；其他对象不新增 SpecFlow 删除入口。针对性回归见 `test/developer-work-items.integration-spec.ts`。
