# NestJS 开发规范（精简版）

用户已确认采用最新 Nest CLI 初始化；当前为 NestJS 12 + 配套 Fastify 5、TypeScript 6、ESM/Vitest，Zod 4 使用框架内置 Standard Schema 与 Swagger 12 集成。Prisma 6及业务模块已接入，当前真实开发/测试库为CynosDB MySQL8.0.30；生产MySQL8.4基线保留，实际容器验证待验。七牛SDK与业务边界已实现并有桩验证，真实云联调待验。按官方 Module/Controller/Provider/DI、Guard/Pipe/Filter/Interceptor 分工，目录按实际用例建立，版本以 package.json/lockfile 为准。

## 1. 启动与目录

`main.ts` 仅创建 NestFastifyApplication、调用统一 setupApp 并 listen；`bootstrap/setup-app.ts` 装配前缀、CORS、安全/校验/错误处理和日志；`app.module.ts` 仅聚合模块。HTTP 测试调用同一 setupApp，避免测试与生产遗漏全局守卫/校验。需要 DI 的增强器在模块以 APP_GUARD/APP_PIPE/APP_FILTER/APP_INTERCEPTOR 注册一次，避免重复执行。

```text
src/
  main.ts
  app.module.ts
  bootstrap/setup-app.ts
  config/                       # 环境校验、类型化配置
  common/
    decorators/                 # Public/CurrentActor 等跨模块边界
    guards/                     # 全局身份/粗粒度角色检查
    pipes/                      # 公共输入转换/校验适配
    filters/                    # 统一响应外壳与错误映射
    interceptors/               # 响应外壳、requestId/观测等横切处理
    types/                      # 公共稳定类型；身份 Actor 在 modules/identity/actor.ts
  infrastructure/
    database/prisma.service.ts
    storage/                    # 七牛 SDK 薄适配，不含业务授权
  modules/
    tasks/
      tasks.module.ts
      tasks.controller.ts
      tasks.service.ts
      tasks.policy.ts           # 对象授权确有复用时建立
      dto/                      # 输入 schema/DTO 与响应定义
      tasks.service.spec.ts
test/                           # 集成/E2E
prisma/
  schema.prisma
  migrations/
```

`prisma/` 与集成/E2E 的 `test/` 位于仓库根，单元测试邻近实现。业务域按 auth、tenants、projects、tasks、iterations 等实际用例建立，不强制每张表一个模块。

- Controller：HTTP 路径/状态、DTO、Actor、调用 Service；不访问 Prisma 或七牛 SDK。
- Service：校验业务条件、授权/状态、编排数据操作、事务与审计；简单场景直接注入 PrismaService。仅查询明显复杂/重复时再提专用查询或仓储，不预建通用仓储与基类。
- Provider：通过构造器 DI；模块只 exports 真正需要的能力，调用者显式 imports。先拆职责解决循环依赖，不用 forwardRef 掩盖互相写业务规则，也不将所有模块设 Global。
- Singleton 服务无可变 request/user/tenant 字段；Actor 显式传入用例。跨模块只调用其公开服务/契约，当前模块拥有本域写规则；跨域原子用例由明确编排者管理事务并传事务上下文，不绕开对方授权/状态检查。
- 文件沿 Nest 风格 kebab-case + 后缀 `.module/.controller/.service/.dto/.spec.ts`，类 PascalCase、方法 camelCase；私有实现不从全局 index.ts 任意暴露。

### ESM 与编译配置

- 本应用由 [package.json](../package.json) 的 `type: module` 和 [tsconfig.json](../tsconfig.json) 的 NodeNext 配置共同确定模块行为。源码中的相对导入与再导出使用编译产物的 `.js` 后缀，如 `import { AccessService } from '../access/access.service.js'`；动态相对导入同样遵循此约定，不依赖省略后缀或隐式目录解析。
- strict、索引访问检查、模块隔离及装饰器选项以 tsconfig 为准；生产编译范围见 [tsconfig.build.json](../tsconfig.build.json)，不为绕过类型错误放宽配置。纯类型与 DI 所需运行时值的导入区别见下节，不直接套用前端 bundler 的导入规则。

## 2. 请求分工、DTO 与响应

- Middleware 负责 requestId 等基础信息；Guard 验证身份和入口权限；Pipe 解析/校验参数；Service 判断对象授权与业务状态；Filter 映射异常；Interceptor 做观测等横切处理。业务规则不塞进装饰器或通用拦截器。
- 默认全局认证，只用明确 Public 标记开放登录/注册/邀请/恢复等端点；平台/组织/项目权限分开。Guard 先认证后授权，通过 Nest DI 注册，有集成测试证明真实顺序。
- Body/Query/Param 都定义 Zod schema，通过参数装饰器的 schema 选项和内置 StandardSchemaValidationPipe 校验；响应用 StandardSchemaSerializerInterceptor/SerializeOptions，Swagger 用同份 schema 生成契约。不再安装旧 nestjs-zod 或同时维护 class-validator 规则。启用严格字段策略，受保护的 tenantId/role 等不能通过 body 批量赋值。
- DTO class 和 DI token 等需要运行时存在的对象用值导入，只有纯类型用 import type，不能让类型擦除破坏反射/校验。
- 查询参数明确数字/布尔/日期转换与边界；分页大小、排序字段白名单及同项目关联在服务端校验。输入实体与更新允许字段分开，Patch 不能靠 Partial 数据库实体替代规则。
- 接口前缀统一 /api；资源路径复数，用明确命令表达 reopen/archive/close 等受限动作，不开放任意 status 更新绕过状态表。具体路径和 version/idempotency 字段在功能契约中定义。
- 返回显式响应 DTO/select/mapper，绝不直接返回含凭据的数据库整行；响应 schema 与 OpenAPI 同源。普通 JSON POST 成功统一返回 HTTP 200，显式异步 202、无正文 204 与原生流响应保持各自状态；成功与失败统一返回 `{code,data,message,success,requestId,errors?}`，HTTP 状态保留真实 4xx/5xx，不把失败包装成 200；204、CSV/附件流和健康检查不套壳。`code` 为数字业务码，内部稳定英文码集中映射。
- 七牛返回 401/403 是上游调用失败或配置问题，不直接转为用户会话失效；转成明确业务/上游错误。未知错误对外不暴露堆栈、SQL、密钥或文件路径。
- 原生 Fastify request/reply 只在适配边界使用；普通 Controller 返回对象，流式下载按已锁版本能力使用 StreamableFile/正确流响应，不让通用 JSON 包装破坏流。

全部REST入口已推广薄组合声明：普通JSON/204用`ApiEndpoint`统一operationId、实际HTTP状态、ApiResponse与SerializeOptions，普通JSON成功只声明200并提供schema，204不配置输出schema；全局响应拦截器只兜底把遗漏的POST 201归一为200，不改显式202/204、错误或原生响应。顶层数组响应如`/me/tenants`须用`serialize`显式保留逐项schema；动态202仍由handler设置并额外声明ApiResponse。Excel、附件、HTML用`ApiRawEndpoint`只组合操作/状态/文档，不配置JSON序列化；保持原Header、Public、CookieWrite、RawResponse及Req/Res适配。历史 MCP 路由已移除。这些帮助函数不负责权限、事务或幂等。

`ApiIdempotencyHeader`仅复用小写头的契约声明，真实幂等继续在Service事务中执行。多个路径参数优先原生`Param({ schema })`和共享作用域schema，保留不同入口原UUID版本、大小写与Nil/Max范围；不能把旧通用UUID入口统一收紧为v7。原feature/key/schema约束复用，迭代关闭序号保留ParseIntPipe。参数校验失败统一FIELD_VALIDATION(1005)，HTTP仍400；具体输入规则核对对应 Controller/schema 与 [OpenAPI](../openapi.json)。

公共错误定义仍只有problemSchema；OpenAPI通过Standard Schema转换钩子将其导出为Problem组件及$ref，保留各接口原有错误状态、media type和响应头。不要手写另一份错误schema，也不从Swagger元数据反向驱动运行时授权/序列化。类级认证/标签/错误声明暂不全站替换。

### Zod 4 错误字段

Schema/check 的自定义提示可使用 `error` 参数，如 `z.string({ error: '请输入文本' })`，也可沿用现有字符串简写；这里不是 issue 对象。`ctx.addIssue({ code: 'custom', message: '日期范围无效' })` 创建 issue 时仍使用 `message`；`safeParse` 失败结果的 `error` 则是 ZodError 对象，其 `issues` 中各项通过 `message` 提供提示。按字段所在位置区分用途，不全局替换 `error`/`message`，不为统一形式重写已有正确校验。接口参数错误继续沿用既有业务码和响应外壳，不将 ZodError 原样作为业务响应。

## 3. 租户、权限与状态

- 身份上下文使用 [Actor](../src/modules/identity/actor.ts)，来自验证后的身份；token 的 tenantId 是作用域线索，当前租户状态、成员资格和项目访问必须实时查询/校验，不能信任旧 JWT 角色或客户端传的 tenantId。
- 所有对象读写、列表、count、聚合、搜索、导出、附件与 Skill 来源读取都带作用域；读 ID 时在查询中绑定 tenant/project，不先按全局 ID 取内容再交前端过滤。
- 对象授权和状态条件在 Service 中统一，后台任务/模块间调用也走同一规则。成员筛选/聚合维度是一项授权，不只限制备注字段；平台身份不获得业务读取权。
- 按现有状态规则显式实现动作；归档业务只读但允许安全权限管理/交接；任务重开不改变排期；关联任务随需求改排，独立任务保留自身排期。具体允许动作核对相关 Service、策略与测试；改变规则须有明确需求并同步验证。
- 更新带版本条件，冲突返回 409 并保留已成功数据。状态/归属/操作记录/必要审计及通知事件一起原子提交；幂等标识绑定租户、操作者、操作与输入，同标识不同输入冲突，不能复用他人结果。
- 操作提交时重验权限与归档/源状态，通过短事务、条件更新/必要锁保证竞态一致；仅在 Controller 事先查一次不满足要求。同状态或同请求重放不制造新事件、不回滚后续状态。

## 4. 数据、外部服务与配置

遵循[代码可读性与封装](../../AGENTS.md#代码可读性与封装)。后端实现还需核对以下两点。

- 查询按用例显式选列。Prisma 使用 `select`，原生 SQL 只投影响应、鉴权和业务判断需要的字段。关联数据同样裁剪，仅用于过滤或排序的列无需返回。写入只需确认结果时检查影响行数，区分未找到、版本冲突和无需变更。
- 只为恢复、协议转换或清理捕获异常。保留错误原因，传播取消信号，明确流、临时文件和槽位的释放责任。可恢复的清理失败不得掩盖主错误，未知异常由转换边界记录一次脱敏信息。不得用空集合或默认值伪装成功。

- 生产变更使用 Prisma migrations；已应用迁移不可改写，修正用新迁移；部署单独执行迁移而非各副本竞争启动迁移。db push/reset/清库只用于明确可丢弃环境，演示 seed 独立且幂等。
- 列表有上限与稳定排序，组合索引依据真实 tenant/project 查询，关键统计在数据库聚合；避免 N+1/全表加载。工时用精确表示计算，日期/时间和序列化按现有接口 schema 与前后端契约。
- 事务只包短数据库操作；不在事务内等待七牛。云操作成功但本地提交失败登记补偿，删除先逻辑不可读再幂等物理清理；多实例任务用已选 MySQL 协调，不把锁或会话仅存在进程内。
- Fastify 5 上传沿已选 @fastify/multipart，明确文件/请求/反向代理大小限额，实际字节类型检查及取消清理；不要照抄 Express/Multer 上传代码或 Nest 新版本特有 multipart API。七牛 SDK 仅存取流/对象，业务访问仍在附件服务，浏览器不获存储签名地址。
- ConfigModule/ConfigService 统一配置入口，环境在启动时校验；DB/JWT等核心必需配置错误则失败。七牛尚未配置是产品允许状态，文本业务仍能启动，相关能力明确不可用；启用后再校验完整配置。
- 日志用 pino，记录 requestId、必要 actor/tenant、动作、耗时和结果；密码/token/Key/签名 URL/业务正文脱敏。审计与调试日志分开，异常保留可定位信息而不向用户泄露细节。

普通请求与文件传输的端到端预算及代理配置见 [部署说明：配置与启动](../../deploy/README.md#配置与启动)。调整超时时同时核对服务端、代理空闲读取与客户端总预算，不能将这些不同含义的时限混用。

性能与并发沿用现有实现边界：资格保护和状态变更区分共享/排他锁，不把所有业务写入串到tenant/project排他锁；修改父级不变量的命令直接取所需排他锁，避免锁升级。发布确认/移排/撤权使用同一事务内的集合SQL，不逐任务查工时/历史或分批提交。列表摘要与精确count按同一授权/过滤及读视图查询；显式设置DB/事务预算与资源上限，查询超时不能伪装空结果。容量和性能是否达标须通过目标环境实测。

需求状态（推进、取消、重开）与切换迭代命令只返回 `id/version/status/iterationId/updatedAt`，不组装完整详情；旧幂等详情响应按此字段集投影重放。写入后无需使用实体的审计、范围事件和幂等结果使用不回读实体的写法。切换需求迭代持有项目共享资格锁和需求排他锁；发布确认、任务关联重写使用项目排他锁，全部关联任务对齐与需求归属在同一事务提交。

普通需求 PATCH 返回 `id/version/updatedAt` 及本次提交字段的服务端结果；正文 JSON 按字段增量返回，null 表示清除对应旧 JSON，未涉及正文保留。资料写入只返回节点 ID、节点/内容版本及树/PRD 版本；业务模块批量新增返回新增项与集合版本，重命名返回单项与集合版本，删除只返回集合版本。写接口不为响应回查完整对象或整份列表；资料排序在需求锁保护下使用单条集合 UPDATE，并仅递增受影响节点版本。

任务字段更新（网页及开发者 REST）只返回 `id/version/updatedAt` 与本次提交后需要合并的字段；状态命令只增加 `status/iterationId/blockedReason`，旧幂等详情回执按此字段集投影。普通字段更新不查询正文、标签和用户关联；仅在正文/附件校验或对应关联字段变更时查询必要数据。状态历史、审计与通知记录保留在业务事务内，更新使用显式版本条件且无需回读完整实体。开发者任务状态/交付入口同样只返回最小状态回执；重放继续区分当前状态与原 appliedVersion。

任务字段更新将锁定任务与读取更新所需状态合为一次查询；未提交关联字段时不重写需求与迭代归属。负责人回执复用资格校验已读取的成员摘要。负责人变更通知仅在调用方已于同一事务持有有效作用域与任务锁时复用源对象校验，接收者资格、通知默认值及个人偏好仍通过当前锁定查询读取；任务、通知和审计继续原子提交。

### 接口性能优化

技术方案保存复用当前锁定来源的哈希和写入返回值，避免再次加载来源。缺陷 PATCH 仅在正文发生变化时加载并更新旧正文 JSON，回执复用更新返回的完整详情投影，历史、审计和必要通知仍在同一事务内完成。

需求澄清项和任务正文复用事务内的锁定读取。缺陷 PATCH 合并锁定和标量读取，测试用例正式执行及冒烟复用写入返回的详情，仍按原规则限制审计摘要。迭代保存一次读取需求数和任务数，阶段写入复用锁内授权及已更新的迭代行。发布风险读取合并为一次查询，继续核对确认摘要。删除使用存在性检查保留有关联工作项的拒绝条件。

迭代发布保留项目级共享授权锁，独占目标迭代的主键和该迭代需求。关联任务、用例和缺陷在同一事务锁定后重新计算确认摘要。新增关系受现有外键检查约束，运行连接须保持外键检查启用。发布使用 Read Committed，其他迭代仍可更新自己的对象。

缺陷优先级试点将同一事务中的字段更新、历史和审计合并为一次存储过程调用。网页和开发者入口继续先走同一服务的实时授权、对象锁及版本验证。其他字段使用现有更新方式。启用条件和按过程授权见[部署说明](../../deploy/README.md#缺陷优先级库端命令)。

#### 写入提速进度

截至 2026-12-04，需求、任务、迭代、测试用例和缺陷的首批事务内优化已完成。迭代发布已缩小锁定范围。专用 MySQL 上的并发测试确认同项目其他迭代可继续写入，发布会发现先提交的风险变化，后加入的关联对象须等本次发布提交。

缺陷快捷改优先级的库端命令已完成试点。专用 MySQL 上，每条路径各取 8 次交错采样，单次 HTTP 写入的 SQL 次数从 19 降到 15，中位耗时从 391.6 ms 降到 314.0 ms。该阶段含开发者入口在内的 37 项集成测试通过，覆盖同版本竞争、审计失败整笔回滚和发布并发。

- **待开发**：按收益验证并推广到需求基础字段、任务基础字段、迭代普通编辑和用例结果登记。Skill 批量保存测试用例目前仍逐条提交。批量入口须保留逐项幂等、来源和容量校验，以及部分成功的可恢复结果。
- **待目标环境验证**：库端命令默认关闭。目标环境应用迁移及过程授权后，再以代表性并发负载对比延迟 p50/p95、锁等待和失败率，确认收益后逐步放量。[启用办法](../../deploy/README.md#缺陷优先级库端命令)

当前优化以减少数据库往返和重复读取为主，保持既有响应、版本、幂等、授权及事务边界。

| 范围             | 实现与边界                                                                                                                                                                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 登录鉴权         | 普通 Web 鉴权一次读取用户必要字段及有效会话 EXISTS，避免会话族多行放大；JWT、停用、撤销、过期、tokenVersion、时间判断及错误语义保持。业务提交前仍执行锁定授权。                                                                                                                                                 |
| 同事务授权       | 评论、迭代、缺陷、任务的附件写入复用同事务已保护的作用域，仍验证对象编辑权、用途及引用。SpecFlow 任务交付创建评论复用同一写作用域；公共入口独立授权，内部已授权步骤传递对应上下文，不提供通用 skipAuth。                                                                                                        |
| 通知             | 状态流转、评论和对象维护复用同事务已锁定或新建的源对象及有效作用域。接收者资格、组织默认值与对应个人偏好通过一次当前锁定 JOIN 读取，保留 comment/mention 优先级、去重及排除本人；后台通知保持完整来源验证，到期提醒仍核对当前状态及负责人。通知默认值联查不再另开设置查询，日期用途仍只读取时区。               |
| 批量创建与校验   | 任务拆解导入复用一次项目、来源、责任人和公共日期读取，一次预留编号范围，沿用单条创建规则和上限 8 项；没有新增批量框架。通知偏好按唯一键排序批量 upsert，保留旧 id 并显式更新 updated_at。用例导入按排序、去重后的责任人集合加锁，检查完整返回集合，保留 UUID 大小写兼容。历史、审计、通知与业务一起提交和回滚。 |
| 必要字段与来源   | 缺陷状态判定只读实际使用的标量；项目列表显式 select。技术方案列表在原需求存在性查询中读取一次来源并复用，保持原 hash 算法、输入顺序及快照，不用普通业务版本代替正文来源。                                                                                                                                       |
| 文件与开发者读取 | 需求资料节点与附件可读性在同一初始事务内查询，元数据仅在该次读取中传递。云 I/O 之后继续重验资格、有效引用与来源修订。开发者 REST 外层只处理容量及响应大小，业务服务各自完成授权，内容服务保留 I/O 后重验。                                                                                                      |

授权上下文和初始附件元数据只在已知内部调用链中复用，必须对应同一主体、租户、项目及读取/写入阶段；不是跨请求缓存，不接受客户端提供，也不能用其他事务的上下文替代写授权。

业务列表、统计、权限、会话及写入判定没有增加缓存。搜索分词配置 `ngram_token_size` 复用仍为后续候选：只有代表性搜索实测表明必要时才增加一个局部字段，并保持惰性加载、并发合并、有效期与失败重试；不引入通用缓存框架，启动及 OpenAPI 导出仍无需数据库。

幂等快路径继续后置：当前驱动对 ON DUPLICATE KEY UPDATE 的首次插入和重复无变化均返回 1，不能用 affectedRows 判断请求所有权。普通 INSERT 后处理幂等唯一键冲突是待验证候选，其重复键共享锁与现有 upsert 的排他锁不同；须验证至少三请求同键时的锁升级、死锁及重试覆盖，以及摘要冲突、到期回收、旧响应投影、重放授权和业务回滚，再决定是否替换公共工具。

写授权 JOIN、重开迭代缩锁及删除只读事务保留专项论证；外层 FOR SHARE 不会自动保护 EXISTS 子查询中的凭据记录，还须核对锁集合、顺序、拒绝优先级及 Web/PAT 差异。搜索保留 FULLTEXT、编码精确匹配及短词/特殊字符 LIKE 回退。重查询限额、连接池及事务等待参数维持原配置，先缩短事务，再按并发实测处理容量及已映射的 503 错误。数据库部署位置、Nginx 压缩与 HTTP/2 单独核对部署条件。

验证比较相同接口、分支和数据量的真实带鉴权 HTTP 请求，单独记录 SQL 次数、SQL 累计耗时、事务回调及总耗时；首次写使用新幂等键和有效版本，重放另外测量。串行少量样本用于定位往返开销，不代替并发压测或生产 p95；容量调查再分解连接和锁等待。临时采样只记录次数、耗时和阶段，不记录参数、凭据或业务正文。每批仅执行直接相关的类型、lint/格式及数据库成功/拒绝、版本、幂等、持久化和并发检查；内部实现不改变契约时复用已有契约检查。

## 5. 测试与质量

- 单元测试邻近实现；仓库根 test/ 放集成/E2E。Nest TestingModule 通过 DI 替换真正外部边界；MySQL 事务/索引/隔离验证用真实测试库/Testcontainers，不能用 SQLite 或纯 Mock 证明等价。
- Fastify HTTP 测试复用 setupApp、初始化 Fastify 并在结束 close；对测试工具的适配按实际依赖验证，能用原生 inject 就优先用；若用 Supertest 也必须走真实 Fastify 生命周期。
- 权限、状态、工时、幂等改动覆盖成功/拒绝路径；对同版本双写、日上限并发、归档/失权与提交竞争补针对性集成测试。文件用桩测失败边界，真实联调另报结果。
- ESLint 10 flat config + typescript-eslint 类型检查规则，TS strict，异步不能悬空；Prettier 管格式。ESM 测试沿最新 CLI 使用 Vitest，保留 Node 22 LTS 支持。核心契约/数据库不变量的测试优先于生成无意义覆盖率。
- Swagger 导出与前端生成类型同批同步；请求/响应 schema 有契约验证。测试入口、fixture 与执行条件见 [Server README：验证与契约](../README.md#验证与契约)，专用库约束见 [初始化与数据库](../README.md#初始化与数据库)；实际脚本以 [package.json](../package.json) 为准，按改动选择验证范围见 [根约定](../../AGENTS.md#验证范围)。

## 官方依据与项目裁剪

- [NestJS Modules](https://docs.nestjs.com/modules)、[Controllers](https://docs.nestjs.com/controllers)：参考 NestJS 12 模块封装与 HTTP 分工，按业务域聚合最少必要层次。
- [内置 Standard Schema 校验](https://docs.nestjs.com/techniques/validation)、[序列化](https://docs.nestjs.com/techniques/serialization)、[Swagger 集成](https://docs.nestjs.com/openapi/introduction)：Zod schema 为唯一来源。
- [NestJS Guards](https://docs.nestjs.com/guards)、[Configuration](https://docs.nestjs.com/techniques/configuration)：参考守卫生命周期、DI 和配置入口，固定业务权限及配置可选性以规格为准。
- [NestJS 12 迁移指南](https://docs.nestjs.com/migration-guide)：框架、适配器、CLI、TypeScript 和测试工具配套核对；本项目使用 ESM/Vitest 保持 Node 22 LTS 支持。

核对日期：2026-10-28。Repository 提取门槛、租户隔离、响应错误契约、幂等事务和七牛链路是本项目决定，Nest 官方不替项目规定这些业务细节。

数据约束沿当前模型：单active迭代动作共用项目行锁并锁定当前读；任务删除先锁任务，检查has_close_snapshot与现存工时，工时FK为RESTRICT；幂等scope固定操作码，摘要含真实对象路径/参数/版本，key大小写敏感。登录标识复用 identity 模块的规范化逻辑，不在页面/Controller另写一套判定。具体定义核对 [Prisma schema](../prisma/schema.prisma)、[迁移](../prisma/migrations)、对应 Service 与 [OpenAPI](../openapi.json)。

## 富文本正文

任务、需求、缺陷、平台接入教程的 `documents_json` 是版本化 JSON 正文映射；原 Markdown 列为服务端派生输出，兼容 AI、全文检索、导出和旧客户端。编解码及校验统一在 `common/rich-text`，使用与 Web 相同的 Tiptap 3.33.0 MIT 核心扩展，不启动浏览器 DOM，不引入付费模板。

请求 `documents` 只接受该接口允许的正文字段；版本 1 的 `content` 必须为合法文档树。限制 512 KiB/字段、32 层、10000 节点，限制节点/标记/属性、图片引用、链接协议和尺寸。服务端从 JSON 生成 Markdown 后再次限制 Markdown 字节数，直接从 JSON 图片及链接节点提取资源引用，再复用原附件鉴权与生命周期校验；代码块内的引用字面量不算资源。旧客户端写入某 Markdown 字段时移除对应 JSON，未更新的正文字段原样保留；所有写入跟随原版本检查与事务提交，不新增授权绕过路径。

迁移只添加可空 JSON 列，旧数据保持不变；生成类型通过 OpenAPI 导出、同步 Web 快照及 `api:generate` 更新。

正文与独立附件共用上传校验：单文件上限仍为 20 MiB，支持常见图片、Office、PDF、文本/Markdown/CSV/TSV/JSON/YAML/XML/日志、RTF、ZIP/RAR/7z/GZ/TAR 及常见音视频。文件扩展名、声明 MIME（含常见别名）和内容签名需匹配；文本校验 UTF-8、控制字符和危险 HTML，JSON 另作语法校验；ZIP/Office 检查目录条数、展开尺寸及路径，不按白名单放行伪装文件。下载继续使用原鉴权和 attachment 响应。
