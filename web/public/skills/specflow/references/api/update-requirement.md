# 更新已有需求字段

- 方法与路径：`POST /api/developer/requirements/update`
- operationId：`developerUpdateRequirement`
- 性质：幂等业务写入，`application/json`；工具注入开发者 accessToken，服务端重验组织/项目写权限及版本。
- 执行前按 [更新流程](../../../specflow-prd/references/update.md) 确认实际差异；传输和恢复见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；删除本次未涉及的可选字段，不用空值代替“未修改”。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/update",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "expectedVersion": "{{expectedVersion}}",
    "title": "{{title}}",
    "priority": "{{priority}}",
    "descriptionMd": "{{descriptionMd}}",
    "acceptanceCriteriaMd": "{{acceptanceCriteriaMd}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

| 字段                                 | 来源与约束                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| projectId / requirementId            | 明确选定的项目与已有需求的真实 ID，不新建替代对象。                                        |
| expectedVersion                      | 修改前 get-requirement 的 data.requirement.version，原生非负整数。                         |
| title                                | 可选，用户确认的新名称，1～200 字符，不可 null。                                           |
| priority                             | 可选，用户确认的 P0/P1/P2/P3；未修改时删除，不采用默认 P2。                                |
| descriptionMd / acceptanceCriteriaMd | 可选，实际确认的完整 Markdown，每字段 ≤100 KiB；仅明确清空时用 JSON null。未涉及字段删除。 |
| idempotencyKey                       | 本次字段更新单独生成并保存的稳定键，1～64 个可见 ASCII 字符。                              |

四个可选业务字段至少一个存在。接口不接受 assigneeId、iterationId、status、documents、attachments 或标签；不把原读取对象整行发回。只改名称/优先级时省略正文，以保留其 JSON 排版；改 Markdown 时沿用原投影和附件引用规则。更新不自动插入版本表或升版。

## 成功与恢复

HTTP 200、外壳 success=true 后，data 包含原 id、最新 version、updatedAt，以及本次实际提交字段的服务端结果；省略未修改字段。修改 Markdown 时还返回对应 documents 项，null 表示清除该字段的旧 JSON。此结果用于合并更新，完整内容仍通过读取需求获取。保存结果后 get-requirement 回读实际当前状态（includeRelatedTasks=false）；不据此自动更新 PRD/HTML、改变负责人或推进需求。

expectedVersion 过期返回 409 VERSION_CONFLICT；同键不同参数返回幂等冲突。无权/归档按现有规则拒绝；同键重放仍重验访问、归档和对象存在。成功重放返回原操作快照，不重复递增版本或新增变更记录。

结果未知时保留原身份、对象、完整字段与 expectedVersion、稳定键，按协议最多一次原请求恢复。不能仅替换版本/键重发；重读发现变化时保留草稿、比较并确认新的具体操作。

<!-- contract-operation: developerUpdateRequirement; sha256: 0eac742444604d4d2a699193cefd5dac0773fa285077a5dffb84301b6898eca6; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
