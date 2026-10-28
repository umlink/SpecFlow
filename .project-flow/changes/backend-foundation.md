# BE-01 后端测试与业务基础

## 目标与边界

按用户逐模块自测后继续开发全部v1接口的授权，完成BE-01；关联REQ-010/016、NFR-005/007。独立测试库、UUIDv7、精确工时/日期、事务内审计和短写幂等，不引入通用框架。

## 行为与验收

测试只连接显式TEST_DATABASE_URL且库名为krflow_test，不reset开发库。幂等同键同参回放，同键异资源/版本409，事务失败键/业务/审计一并回滚；精确十进制及租户日历边界有单元测试，真实MySQL验证原子性。

## 契约与数据影响

无新业务API/迁移；复用现有表。新增独立测试数据库及忽略的本地配置，不提交凭据。

## 最小任务

建立测试库 → 基础函数 → 单元/真实DB集成/质量检查 → 记录结果后进入BE-02。

## 验证结果

已应用已提交的 initial_schema 迁移至独立 `krflow_test`，没有 reset/drop 或修改 `krflow-dev`。测试凭据仅位于Git忽略的 `.env.test`，测试启动显式要求TEST_DATABASE_URL并校验测试库名。

- Node24.22.1 / pnpm10.33.4；UUID依赖固定11.1.1，保持已选主版本。
- `pnpm exec vitest run src/common/utils/exact-hours.spec.ts`：3项通过，覆盖精确步长/大合计、非法日期/租户零点、摘要资源/版本绑定与UUIDv7；Date及非有限数不允许悄悄进入请求摘要。
- `pnpm exec vitest run --config vitest.config.integration.ts test/foundation.integration-spec.ts`：7项真实MySQL集成通过；同参回放不重建业务或审计、不同资源/版本冲突、大小写键区分、动作失败整体回滚、外层事务失败撤键、同键并发只有一次业务效果、到期键在行锁内回收。仅清理本次随机fixture。
- `pnpm typecheck`：通过。
- 本模块定向ESLint/Prettier检查及 `pnpm build`：通过。
- 首次全量 `pnpm lint` 检出并行jobs测试的require-await问题，已通知对应模块处理；本模块定向检查通过，不将其他模块当时未通过的全量结果记为通过。
- `git diff --check`：通过。

本模块没有新增HTTP路由，因此没有改OpenAPI/前端生成类型。BE-01只证明业务基础和数据库事务不变量，不代表认证/租户权限/工时业务接口或MySQL8.4性能验收。
