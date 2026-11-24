# 替换已有 PRD 或 HTML 文件

- 方法与路径：`POST /api/developer/requirements/resources/replace`
- operationId：`developerReplaceRequirementResource`
- 性质：幂等业务写入，`application/json`；使用开发者 accessToken。
- 执行前按 [更新流程](../../../specflow-prd/references/update.md) 确认目标节点与实际文件；共享恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值，不发送模板元数据到业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/resources/replace",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "resourceId": "{{resourceId}}",
    "expectedVersion": "{{expectedVersion}}",
    "treeVersion": "{{treeVersion}}",
    "attachmentId": "{{attachmentId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

以上字段均必填。

| 字段                      | 来源与约束                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| projectId / requirementId | 已明确的原项目与原需求。                                                                           |
| resourceId                | get-requirement 的 prds.items 或 prototypes.items 中选定的 file 节点 id，不是 attachmentId。       |
| expectedVersion           | 该原节点的 version（非 contentRevision），非负整数。                                               |
| treeVersion               | 同次需求上下文的 prds.treeVersion；PRD 与 HTML 共用需求资料树版本。                                |
| attachmentId              | 已确认新文件按原节点 category 上传后返回的 data.id；必须属于本需求、用途匹配、尚有效且由本人上传。 |
| idempotencyKey            | 本次节点替换的独立稳定键，1～64 个可见 ASCII 字符。                                                |

读取用户指定的原节点，目标有歧义时才请用户选择。展示修订后的实际文件，确认替换后上传。上传前保存基线；上传后重读节点及树，确认没有来源变化，不能拿最新版本直接覆盖原确认基线。接口从原节点确定分类，保留 id、name、parentId；不接收 category/name，不通过新增挂载代替替换。

服务端沿用当前上传者、项目负责人或组织管理者的文件替换规则，并在事务中检查节点版本、树版本、附件用途与归属。无权时停止；不改用另一个需求或节点绕过限制。

## 成功与恢复

HTTP 200、外壳 success=true 后，data 与 [挂载响应](attach-resource.md#成功数据与后续操作) 同形：node、treeVersion、prdVersion。记录真实 node.id、version/contentRevision 与本次请求的 attachmentId，回读同节点；PRD 重新取实际正文，HTML 目录回读不等于执行预览。每笔新提交的替换都会递增节点 version、contentRevision 和 treeVersion，即使文件字节相同。prdVersion 仅在 PRD 文件摘要变化时递增；同一成功请求的幂等重放返回原结果。

版本冲突保留候选文件及成功上传的 attachmentId，比较后确认新的操作；不换键绕过原未知结果。替换结果未知可按通用协议最多一次同身份/同参数/同键恢复；上传本身没有业务幂等，未知时不自动重传。各份文件分别记录，不承诺与需求字段更新整体回滚。

<!-- contract-operation: developerReplaceRequirementResource; sha256: 19fca97d1f08489e3f611a844705b555199956a6ba865c6b3ea74705040d5c8b; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
