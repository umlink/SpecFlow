# BE-18 AI 管理设置与调用基础

## 目标与边界

关联 REQ-009、B-01/07/09/10、AC-085/086/091/094/097。提供组织 AI 配置、提供商、三能力模板、虚拟预览、连接测试、用量与业务调用共用边界。拆解确认/周报/风险建议的业务接口分别由 BE-19/20/21 实现；本项不自动创建任务或执行模型工具。

## 行为与验收

当前 Owner/Admin 管理配置；正常成员只能读取脱敏能力可用状态。AES-256-GCM 主密钥版本、租户/提供商 AAD 保护 Key，空值更新保留旧 Key。保存校验 version；关闭总开关/能力/提供商/工时外发同事务使受影响在途及未确认拆解失效，恢复不复活。内置默认模板随 TypeScript 构建发布且不可覆盖，恢复由保存 null 清覆盖；预览只用虚拟数据，不调供应商。

## 契约与数据影响

沿 API §9 与 §7 availability 实现真实 Zod/Controller。无新表/迁移。调用使用 OpenAI SDK 5、maxRetries=0，仅临时故障应用重试一次；固定总预算不超过125秒。部署允许 origin、已知模型预算先校验；禁止重定向，响应最多2MiB；每副本最多2个、同组织1个在途，无等待队列。候选连接测试只存 Key 的不可逆摘要。业务请求只存原始参数白名单及输入摘要，不持久化临时正文；成功周报的提交回调与请求成功同事务。配额沿 architecture §5.1 检查全部 feature 已结算 token，无预留/硬封顶；每次发送前登记 attempt 预算，实际/估算量 CAS 结算一次，迟到不重复。

## 最小任务

配置与内置模板 → 供应商/加密/预算 → 请求幂等与计量/恢复 → 真实 HTTP/数据库自测 → 根代理导出契约及生成前端类型。

## 验证结果

- `pnpm exec vitest run --config vitest.config.integration.ts test/ai-foundation.integration-spec.ts --reporter=verbose`：跨BE-18/19/20/21全集36/36通过，211.45s；随后新增最终提交deadline条件失效用例1/1通过（8.06s），当前共37项真实Fastify/MySQL集成覆盖。连接测试失败同键仍返回Problem、成员侧工时建议可用标志的增强断言2/2通过（16.60s）。
- `pnpm exec vitest run src/modules/ai/templates.spec.ts src/modules/ai/ai-input.spec.ts src/infrastructure/ai/ai-provider.spec.ts`：9项通过，含本地真实HTTP OpenAI SDK协议/禁止重定向和自动重试/响应上限/截断实际usage、Markdown图片/HTML裁剪及必需上下文不重复。
- `tsc --noEmit`、所属源/测试ESLint零警告、Prettier及`git diff --check`通过；根代理统一构建、OpenAPI/前端类型和全量回归。
- 首轮全集暴露8条确认重复空引用SQL逼近5s事务预算及测试Provider只配1s却等待多次真实HTTP的超期，另出现一次fixture连接池获取超时。TasksService新建空引用优化和测试配置30s后全集通过；未放宽实际事务/模型预算，未据此声称部署容量已达标。
- 回收仅查询processing请求/尝试并CAS结算，由新迁移`20261028000200_runtime_query_indexes`提供两条恢复索引；测试显式限定自身tenant，不触碰其他fixture。模型最终成功在业务回调后再检查固定deadline，失败回滚全部业务写但保留已发生用量。

默认模板随TypeScript构建发布，必需上下文只补模板未引用的变量，避免默认事实被发送两遍。普通成员availability只额外暴露风险能力的timeBasedAdviceAvailable，不公开管理员配置。供应商真实凭据/质量未验证，业务外部模型为Provider桩，数据库与HTTP是真实实现；参考已核对的[OpenAI SDK 5.23.2官方说明](https://github.com/openai/openai-node/blob/v5.23.2/README.md)。
