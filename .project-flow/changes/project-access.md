# BE-05 项目与实时作用域授权

## 目标与边界

关联REQ-002/011、API§4、B-01/B-09/B-10与BE-05。提供Access和项目管理接口；依赖认证Actor和数据库当前角色，不调用组织Controller/Service。按用户并发开发授权与组织模块独立推进。

## 行为与验收

平台角色不绕过业务成员资格；Owner/Admin未入项目只能管理元数据/访问权。内容写入归档拒绝，成员管理与必要交接为显式例外。最终事务内当前读保护账号/会话/租户/项目资格；版本、负责人交接、清空负责人及失效临时上传/AI请求同事务。

## 契约与数据影响

实现已有项目接口及OpenAPI，复用35表，不新增成员version或迁移。Access公开account/tenant/project，事务内区别共享/排他锁。

## 最小任务

Access稳定返回类型 → 项目用例/Controller/DTO → 真实HTTP/MySQL授权与归档/撤权测试 → 质量/契约检查。

## 验证结果

- 独立krflow_test真实Fastify/MySQL集成8项通过：项目/leader/成员区间原子创建，Owner非成员管理与内容隔离，跨租户，权限与负责人保护，归档只读/访问管理安全例外，撤权负责人确认与上传/AI失效不复活，成员区间追加，当前组织/资格实时重验，同版本并发仅一成功/幂等创建重放，以及禁用目标账号/日期校验。
- 模块ESLint、Prettier及git diff --check通过；Access/Projects最初全量typecheck通过。后续父任务并发新增Workspace时全量typecheck因Workspace调用尚未完成的AuthService.issueAccess失败，该非本模块错误由父任务完成整合后复核。
- MySQL raw unsigned int在边界以number|bigint校验后转换为uint32范围number；管理项目的普通leader不能误走tenant管理员限制。
- 已声明12个方法/路径、稳定operationId、响应/错误schema、写入Idempotency-Key和Bearer元信息；由父任务注册ProjectsModule并统一导出OpenAPI/同步前端类型。尚无浏览器/负载或真实云验收，本模块只复用temp/AI失效字段和原清理任务。


父任务补齐AuthService.issueAccess后再次执行全量tsc --noEmit通过；先前并发开发中的暂时类型缺失已解除。模块导契约与前端生成链由父任务统一执行。
