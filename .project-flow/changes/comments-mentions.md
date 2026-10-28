# 评论、提及与父文档删除衔接（BE-12）

## 目标与边界

实现 REQ-012/015、B-01/B-08/B-09/B-10/B-11、AC-042/043/066/074/075/078/093/098，API §5 评论接口。依赖 Access、附件与通知 emit 的已验证公共契约；不反向依赖 WorkItemsModule。只支持需求/任务评论，不增加迭代评论、审批或外部消息推送。

## 行为与验收

- 当前组织、项目成员与归档实时重验；真实来源必须同项目存在。评论写入对来源行取共享锁，父对象物理删除需排他锁，防止在删除后遗留新评论，同时不将所有评论创建串成父文档排他写。
- POST 创建带 Idempotency-Key；同键同参数只生成一条评论/一次通知，回放前仍检查当前项目和来源、评论未删除。PATCH 校验评论 version，只有作者可编辑，PM 不可冒充作者。DELETE 带所属评论 version 和幂等键，作者或已加入项目的 Owner/Admin/项目负责人可删，删除后 version++，正文不再列出。
- 评论 Markdown 复用业务 100KiB UTF-8 预算；附件输入为 `{mountIds}`。正文/版本、普通与 inline 引用、mentions、真实通知与审计同一事务；无文字也无普通附件拒绝。HTML/脚本原文不在服务端执行，最终页面渲染仍须沿前端统一安全 Markdown 规则，不能把本轮后端测试视为浏览器 XSS 验收。
- 稳定 @ 语法为 `[@label](aiflow-user:<id>)`，等价 Markdown 引用链接也支持；标签文本不代表授权。Markdown AST 解析实际链接，代码块/代码字面量不产生 @；输入 mentions 必须与解析 UUID 集合一致，ID 规范化小写。每次校验当前项目、组织、账号资格，不允许借传任意 userId 发通知；自 @（含大写 UUID）不会绕过操作者排除。
- 创建向来源创建者/负责人及有效 @ 发一个真实事件，重合按 mention 类型和偏好，不回退普通评论。编辑只给本次新增 @ 发提及，不重新通知原关注者；去重事件绑定评论ID/版本。清除 @ 只解除本评论关系，不撤回已有通知。
- 软删除清 mentions 与自身引用，标通知源删除并清标题/正文快照；别的评论/文档引用保留，无引用文件才逻辑删除并排物理补偿。原 readAt 不重置，无伪成功业务通知。
- 来源物理删除时的 `removeForDocument` 使用集合 SQL：锁评论集合→按附件ID升序锁文件→批量解除引用、检测真正孤儿、批量排补偿→批量清 mentions/通知脱敏/软删 version++。不为100条评论逐条执行完整查询链，不整批加载正文。孤儿判断使用 LEFT JOIN 锁定当前读，避免 MySQL RR 旧快照遗漏另一文档新提交的引用。
- 纯数据库死锁/锁等待整体回滚后最多重试两次；每次重新授权/版本检查。事务不包含七牛调用，不能自动重发外部副作用。

## 契约与数据影响

无迁移。已有 comments/mentions/reference/notification 表按上述事务使用。

| 路由                              | 输入 / 响应                                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| GET `P/comments`                  | `documentType=requirement/task,documentId,cursor?,limit?` →`{items,total,pageInfo:{nextCursor,hasMore}}` |
| POST `P/comments`                 | `documentType,documentId,bodyMd,mentions,attachments` + Idempotency-Key →201 Comment                     |
| PATCH `P/comments/:id`            | `version,bodyMd?,mentions?,attachments?` →Comment；至少正文或附件变化                                    |
| DELETE `P/comments/:id?version=N` | Idempotency-Key →204                                                                                     |

Comment：`id,projectId,documentType,documentId,author:{id,displayName},bodyMd,mentions:[{id,displayName}],attachments:{mountIds},version,createdAt,updatedAt`。列表默认20/最多100、稳定 createdAt/id 降序、精确 total 同读视图；mentions/挂载引用按本页集合查询，不逐评论访问数据库。

供父文档编排者调用：

```ts
removeForDocument(tx, actor, tenantId, projectId,
  documentType: 'requirement' | 'task', documentId): Promise<void>;
```

调用方须先授权并排他锁真实父文档，调用本方法后再物理删除，同事务提交。附件模块增加窄方法 `removeCommentDocumentReferences` 支持这一集合用例；不建立通用仓储或删除工作流。

## 最小任务

DTO/稳定 @ 解析 → 评论 HTTP 与权限/版本/幂等 → 附件/通知同事务 → 父对象删除集合衔接 → 真实 HTTP/MySQL 回归 → 根模块集成和统一契约导出。

## 验证结果

- 首轮 `pnpm test:integration test/comments.integration-spec.ts`：8/8 通过（31.55秒）。真实 Fastify/MySQL，未替换 DB；附件仅建立本文件隔离记录，不伪称上传/七牛已在评论测试中实调（上游 BE-07 单独有流式/存储桩证据）。
- 覆盖：创建幂等/来源/精确列表，任意与失权 @ 拒绝/代码块忽略/大小写自身排除，作者/PM边界、新增@、同版本双写、跨项目附件失败整体回滚、多评论文件引用保留、100条父评论集合删除、父删除与新增评论竞争、归档只读/受保护字段拒绝。
- 补充 requirement 来源、mention 关闭不回退、引用形式 @、RR 旧快照之后另一来源新引用保留后：10/10 通过（38.42秒）。根 BE-11 需求/任务删除调用本方法的 HTTP 联动仍由状态模块一起回归。
- 最终全局 typecheck/build、评论/变动附件服务/测试定向 ESLint、Prettier 与 diff 检查通过。不宣称满容量/多副本性能或浏览器 Markdown 已验收。
