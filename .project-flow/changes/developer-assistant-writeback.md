# V11-16 本人任务回写切片

## 目标与边界

用户于2026-10-30授权继续。关联V11-16-AC-04～11及B-01/B-05/B-09/B-10。沿用组织令牌与现有MCP入口，增加本人执行态互转和确认后完成；不增加取消/重开/改派或需求/迭代写工具。保留既有未提交lint修正。

## 行为与验收

- update_my_task_state仅接受todo/in_progress/blocked；阻塞原因必填，版本/本人负责人/组织令牌/项目活动资格在事务内重验。
- complete_my_task须由客户端在展示具体任务、摘要、实际检查与未验证项并获得明确确认后调用；服务端不以confirmed布尔值证明人类确认。服务端仍重验任务/关联需求版本、采用的PRD来源版本，拒绝失权/归档/改派/关闭结转等非法路径。
- 完成状态、摘要评论、历史、必要通知、审计、幂等结果同一事务；检查结果标为客户端自报，不执行上传命令或伪造CI证明。
- 同键同请求返回已记录提交结果，并带当前任务状态；不重复评论/事件。同键异任务/参数/令牌冲突；已终态的新完成请求拒绝，原成功请求可重放。重放仍需当前本人负责人及实时访问资格。

## 契约与数据影响

MCP增加两个工具，参数使用严格Zod校验，projectId/taskId、expectedVersion、关联需求requirementVersion、sources（resourceId/contentRevision）、idempotencyKey；完成另带summary、checks、unverified、可选links和clientName。无新REST、表或迁移；字段上限限制评论大小，来源有序去重校验，不在事务内读取云文件。

响应含task（当前）、appliedVersion（原提交版本）、commentId、replayed，避免把旧幂等结果误认成任务当前状态。MCP JSON-RPC id不代替业务键，幂等摘要包含固定操作、真实资源路径、输入及服务端令牌标识。

## 最小任务

1. 提取既有任务状态和评论创建的事务内入口，网页接口复用原规则。
2. 增加回写用例、来源校验、两个MCP工具及客户端确认说明。
3. 真实测试库验证成功/拒绝、同键重放、并发写与撤权/归档/来源变化，无部分状态或评论。
4. 同步实际能力说明与进度。统一开发Skill及三个真实宿主验收仍单列。

## 验证结果

2026-10-30 实际执行（均使用仓库固定 pnpm 10.33.4）：

- server：`lint`、`typecheck`、`format:check`、`test`、`openapi:export` 通过；单元测试14文件58项通过，导出包含生产构建。REST契约仍为118 paths/149 operations，两端快照未变化；无新增模型/迁移。
- 专用 `krflow_test`：`vitest run --config vitest.config.integration.ts test/developer-task-writeback.integration-spec.ts test/developer-access.integration-spec.ts test/work-item-commands.integration-spec.ts test/comments.integration-spec.ts test/security-regression.integration-spec.ts` 5文件53项通过；随后回写专项14项独立通过，两轮不累加。覆盖并发同键/异键、版本与PRD来源冲突、改派/跨范围拒绝、撤销提交竞争、晚期真实评论后故障的全事务回滚、真实HTTP断线后的原键恢复。
- 首轮回写13项中11项通过，2项因测试将SDK文本参数错误按JSON解析而失败；修正测试解析后最终专项14项通过，不改业务校验规避错误。
- web：全量 `lint`、`typecheck`、`build` 通过；构建仍提示既有大chunk。`api:check` 与本次文档/弹窗格式检查通过。全量 `format:check` 发现本次接入文档及既有 `e2e/support/api-fixture.ts`；本次文档已格式化，未改无关夹具，全量格式仍有该既有问题。
- Playwright `e2e/developer-access.spec.ts` 3项通过（1440/1280/1024）；这是已有令牌生命周期的Mock接口检查，不是客户端写回或人类确认验收。

统一Skill、Codex App/CLI及Claude Code真实宿主连接/确认流程未执行；未调用真实七牛、执行客户端检查命令或新增迁移/部署。本轮源码与共享文档未提交/推送，保留此前概览lint修正。机器可读证据见[回写验证](../evidence/developer-assistant-writeback-validation.json)。
