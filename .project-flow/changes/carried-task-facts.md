# ST-54：同一结转任务的状态边界与事实维护

## 目标与边界

对应 B-01/B-05/B-06/B-08/B-09、AC-010/105 与 state-review ST-54，补齐原先分散验证的精确组合。只增加回归测试与可复用的外部存储桩，不改变业务实现、API、数据库或状态规则。全局状态场景映射由主任务统一整合。

## 行为与验收

分别以 done、cancelled 需求为父对象，使用真实 HTTP 完成一条路径：创建并开始迭代、创建需求和执行中任务、终结需求、关闭迭代；需求留在旧迭代，同一任务结转为空且保留执行状态。

每组均在同一个 task 上验证：

- todo/blocked/done 转换均返回 409 STATE_CONFLICT，任务状态、版本、归属不变。
- 真实上传并绑定图片附件、读取附件、保存内容、创建评论及记录 0.50 小时均成功。
- 单独重开旧迭代不拉回该任务、不改变终态需求归属；上述转换仍返回 409。
- 项目归档后内容、评论、工时、上传四种写入均返回 409；项目撤权后同样四种写入及已绑定附件读取返回 404，没有新增评论/工时或改变任务。
- 恢复项目授权后允许明确确认取消任务；原关闭快照的 JSON 始终完全不变。

## 契约与数据影响

无新增接口或迁移。`test/support/fake-storage.ts` 从原附件测试原样提取 Cloud 桩，保留上传/读取/删除失败、流错误、暂停/迟到上传等行为；`scopedFixture(storage?)` 可选择覆盖 StorageProvider，默认调用保持原行为。没有替换任何业务服务、鉴权或数据库。

每项测试使用独立随机租户/项目/用户，真实 Fastify 与专用 MySQL 测试库；清理只覆盖自身 fixture。对象存储为桩，不能将此验证算作真实七牛联调。

## 最小任务

1. 复用外部存储桩并保留默认 fixture 行为。
2. done/cancelled 两条同任务完整场景。
3. 重新运行原附件 16 项，核实抽取桩没有改变原基线。

## 验证结果

- `pnpm test:integration test/attachments.integration-spec.ts test/carried-task-facts.integration-spec.ts --reporter=json --outputFile=../.project-flow/evidence/carried-task-facts-results.json`：18/18 通过，0 失败。原附件 16 项用时 55.03 秒；ST-54 两项用时 52.91 秒。
- 原附件的 100 引用批量保存、20MiB 边界、容器检测、来源隔离、事务回滚、到期/保存竞争、迟到上传、撤权、归档、流错误和清理 runToken 保护均重新通过；100 引用本轮为 22 条 SQL、1138ms，未改变 5 秒业务事务预算。
- 本任务实际全局 `pnpm typecheck`、测试/支持 fixture 定向 ESLint 通过；主任务另外报告了最新全局类型、lint、格式和 build 通过。
- 独立验证摘要与源文件 SHA 记录于 `../evidence/carried-task-facts-validation.json`。这些是全套基线之后新增的 2 个精确组合，原附件 16 项属于重新验证，不将它们累计成 18 个新场景。
