# Server AI 编码约定

适用本仓。组合工作区同时遵循 [根约定](../AGENTS.md)；独立检出时使用任务提供的有效规格，缺失会影响业务的规则先核实。

- 修改入口、模块、Controller/Service、DTO、鉴权、数据或测试前，必须读 [NestJS 开发规范](docs/development.md) 对应节。业务按 feature module 组织，按需创建。
- 用户已确认采用最新 Nest CLI 初始化：当前 NestJS 12 + 配套 Fastify 5、TypeScript 6、Vitest；Zod 使用框架内置 Standard Schema 与 Swagger 12 集成。实际版本以 package.json/lockfile 为准；Prisma 6 已接入，生产 MySQL 8.4 基线保留，本次开发库实测为8.0.30-cynos；七牛仍待业务接入。
- Controller 处理 HTTP，Service 编排用例和业务规则；通过 DI 获取依赖。默认直接使用注入的 PrismaService，不预建通用 Repository/BaseService/CQRS 层。
- 身份用 Guard，输入用 Pipe，异常用 Filter，通用观测用 Interceptor；注册一次，有依赖的全局增强器通过 Nest DI 注册。
- AuthContext 取自验证后的会话；tenantId、成员资格、项目权限及归档在服务端实时重验。Singleton provider 不保存请求用户/租户到可变成员变量。
- 对象读写、列表、统计、导出、文件及后台执行均守租户/项目范围；授权和状态条件在业务提交时再校验，拒绝跨对象关联。
- 固定状态表实现显式动作；状态/归属/快照/通知原子且幂等，更新检查版本。事务不包住 AI 或七牛网络调用，外部失败走既定补偿。
- DTO/schema、运行时校验和 OpenAPI 使用同一规则来源；返回显式响应对象，不直接暴露 Prisma 整行或密钥；生成文件与已应用迁移保留来源及历史。
- Fastify 上传使用已选 @fastify/multipart；异常码区分用户认证与外部服务错误，供应商 401 不直接透传为用户登录失败。
- API 变化同步 OpenAPI 与前端生成类型；权限/状态/工时逻辑验证拒绝路径、持久化与关键并发。按 [简单 SDD](../.project-flow/development.md) 记录对应 REQ/AC 和实际证据。

已有最小工程、存活探针、OpenAPI 导出及检查脚本；已建立 Prisma schema/首个迁移与共享 PrismaService，开发库已初始化；当前没有业务认证或云服务接入，数据库检查不代表业务权限/并发通过。验证范围见 [初始化记录](../.project-flow/changes/framework-bootstrap.md)，后续业务验收需要各自的真实证据。
