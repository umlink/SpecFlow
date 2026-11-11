# Server AI 编码约定

适用 `server/` 后端应用，同时遵循 [根约定](../AGENTS.md)。按用户需求、现有实现和有效文档直接开发；验证范围按根约定执行。

- 修改入口、模块、Controller/Service、DTO、鉴权、数据或测试前，必须读 [NestJS 开发规范](docs/development.md) 对应节。业务按 feature module 组织，按需创建。
- 沿用 NestJS 12 + Fastify 5、TypeScript 6、Prisma 6 和 Vitest；Zod 使用框架内置 Standard Schema 与 Swagger 12 集成。版本以 package.json/lockfile 为准，数据库与外部服务的实际兼容性按目标环境验证。
- Controller 处理 HTTP，Service 编排用例和业务规则；通过 DI 获取依赖。默认直接使用注入的 PrismaService，不预建通用 Repository/BaseService/CQRS 层。
- 身份用 Guard，输入用 Pipe，异常用 Filter，通用观测用 Interceptor；注册一次，有依赖的全局增强器通过 Nest DI 注册。
- AuthContext 取自验证后的会话；tenantId、成员资格、项目权限及归档在服务端实时重验。Singleton provider 不保存请求用户/租户到可变成员变量。
- 对象读写、列表、统计、导出、文件及后台执行均守租户/项目范围；授权和状态条件在业务提交时再校验，拒绝跨对象关联。
- 固定状态表实现显式动作；状态/归属/快照/通知原子且幂等，更新检查版本。事务不包住 AI 或七牛网络调用，外部失败走既定补偿。
- DTO/schema、运行时校验和 OpenAPI 使用同一规则来源；返回显式响应对象，不直接暴露 Prisma 整行或密钥；生成文件与已应用迁移保留来源及历史。
- Fastify 上传使用已选 @fastify/multipart；异常码区分用户认证与外部服务错误，供应商 401 不直接透传为用户登录失败。
- API 变化同步 OpenAPI 与前端生成类型；权限/状态/工时逻辑验证拒绝路径、持久化与关键并发，测试使用专用数据库并只清理自身 fixture。

启动、数据库与检查方式见 [Server README](README.md)，当前契约见 [OpenAPI](openapi.json)。继续开发前核对相关模块、schema、迁移与测试；模块测试、HTTP 桩、专用 MySQL、真实七牛/模型以及生产部署验收分别报告。编码助手仅提供 SpecFlow REST，保留旧 MCP 代码供隔离兼容测试不代表发布应用开放该入口。
