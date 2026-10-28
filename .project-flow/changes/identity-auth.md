# BE-02 全局认证与会话

## 目标与边界

实现REQ-001的注册、登录、CSRF、轮换/退出/改密及/me，关联AC-001/031/075与B-02/B-09/B-10。默认全局认证，逐次查询账号版本与session family；组织邀请/切换在BE-04，平台恢复在BE-03，不预建空路由。

## 行为与验收

账号规范化、Argon2id、JWT15m、refresh7d哈希存库与Cookie。POST认证写校验Origin/CSRF，旧refresh重放提交撤销family后返回401；改密锁用户后重验凭据版本，撤销旧refresh和恢复链接，新会话只给当前请求。真实HTTP/MySQL验证成功与拒绝、并发及不泄密；浏览器跨标签锁由后续前端验收。

## 契约与数据影响

沿API §2新增实际已实现操作的Zod/OpenAPI；无迁移、无默认密码。JWT/CSRF密钥仅环境变量，缺少配置返回明确不可用；不因可选云服务缺失阻止认证。

## 最小任务

服务/Guard → Cookie/CSRF/错误归一 → 真实集成与质量检查 → 导出契约同步前端 → 更新证据后继续BE-03/04。

## 验证结果

已通过：typecheck/lint/format、6项单元测试、4项框架HTTP、11项真实MySQL/HTTP认证集成测试、生产构建与OpenAPI导出；web快照/类型已生成，api:check/typecheck通过。测试包含注册规范化/重复、Cookie属性、CSRF/外Origin/编码路径、单/并发刷新重放撤family、退出隔离/幂等、改密全部旧会话失效及与刷新竞争、未知账号DB限流、注册IP限流和Argon2两槽。密码安全参数为8～128字符，生产要求DB/JWT/CSRF/HTTPS来源配置。

实现中独立审查复现编码路由绕过后已修为request.routeOptions.url并加入回归；注册使用Fastify路由级IP限流、共享DB失败计数和每副本两槽哈希保护。低粒度进程限流不宣称多副本全局精确配额。错误不输出原始Prisma/凭据内容。

当前只完成后端BE-02认领操作；组织选择/邀请和恢复属于后续任务，浏览器Web Locks/BroadcastChannel尚未实现，不计作双标签UI验收。
