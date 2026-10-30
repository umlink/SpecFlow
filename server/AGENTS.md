# Server AI 编码约定

适用本仓。组合工作区同时遵循 [根约定](../AGENTS.md)；独立检出时使用任务提供的有效规格，缺失会影响业务的规则先核实。

- 修改入口、模块、Controller/Service、DTO、鉴权、数据或测试前，必须读 [NestJS 开发规范](docs/development.md) 对应节。业务按 feature module 组织，按需创建。
- 用户已确认采用最新 Nest CLI 初始化：当前 NestJS 12 + 配套 Fastify 5、TypeScript 6、Vitest；Zod 使用框架内置 Standard Schema 与 Swagger 12 集成。实际版本以 package.json/lockfile 为准；Prisma 6 已接入，生产 MySQL 8.4 基线保留，本次开发库实测为8.0.30-cynos；七牛SDK及上传/读取/引用/补偿业务边界已实现并进行桩验证，真实私有Bucket联调待验。
- Controller 处理 HTTP，Service 编排用例和业务规则；通过 DI 获取依赖。默认直接使用注入的 PrismaService，不预建通用 Repository/BaseService/CQRS 层。
- 身份用 Guard，输入用 Pipe，异常用 Filter，通用观测用 Interceptor；注册一次，有依赖的全局增强器通过 Nest DI 注册。
- AuthContext 取自验证后的会话；tenantId、成员资格、项目权限及归档在服务端实时重验。Singleton provider 不保存请求用户/租户到可变成员变量。
- 对象读写、列表、统计、导出、文件及后台执行均守租户/项目范围；授权和状态条件在业务提交时再校验，拒绝跨对象关联。
- 固定状态表实现显式动作；状态/归属/快照/通知原子且幂等，更新检查版本。事务不包住 AI 或七牛网络调用，外部失败走既定补偿。
- DTO/schema、运行时校验和 OpenAPI 使用同一规则来源；返回显式响应对象，不直接暴露 Prisma 整行或密钥；生成文件与已应用迁移保留来源及历史。
- Fastify 上传使用已选 @fastify/multipart；异常码区分用户认证与外部服务错误，供应商 401 不直接透传为用户登录失败。
- API 变化同步 OpenAPI 与前端生成类型；权限/状态/工时逻辑验证拒绝路径、持久化与关键并发。按 [简单 SDD](../.project-flow/development.md) 记录对应 REQ/AC 和实际证据。

当前后端实现、契约盘点和真实剩余项见[交付状态](../.project-flow/changes/delivery-status-sync.md)、[后端计划](../.project-flow/backend-plan.md)及相关 changes；当前契约读 [OpenAPI](openapi.json)，原 [接口核对](../.project-flow/evidence/api-inventory.json) 保留历史范围。继续开发前核对实际源码与 scripts，区分模块/专用 MySQL 自测、通用附件真实七牛记录、新资料云链路和生产 MySQL8.4/多副本/恢复/容量验收。
