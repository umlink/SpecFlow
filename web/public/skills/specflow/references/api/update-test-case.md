# 确认后更新测试用例

- 方法与路径：`POST /api/developer/test-cases/update`
- operationId：`developerUpdateTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，省略未用可选字段。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/update",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "caseId": "{{caseId}}",
    "data": {
      "version": "{{version}}",
      "title": "{{title}}",
      "basisText": "{{basisText}}",
      "steps": "{{steps}}",
      "businessModuleId": "{{businessModuleId}}",
      "assigneeId": "{{assigneeId}}",
      "priority": "{{priority}}",
      "method": "{{method}}",
      "preconditionMd": "{{preconditionMd}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

data.version 取最新详情非负整数；其余字段只发用户确认的实际变化，允许 businessModuleId、assigneeId、title、priority、method、preconditionMd、basisText、steps，字段约束见创建接口。省略依据表示保留，明确清空传原生 `null`。单改依据只传 `version` 和 `basisText`，保留原始来源快照、正式测试结果及冒烟状态和说明。步骤内容或顺序、方法或前置条件实际变化时正式与冒烟结果重置为 pending，清空冒烟说明。重复提交相同内容时保留原结果；保留未改步骤的 stepId。项目可写、需求未取消，同项目成员和模块关联实时验证。active/retired 均沿原规则可更新。409 保留草稿并重新比较，成功 data 为完整详情。删除后的旧更新重放返回 404。

## 恢复

写前记录身份、原参和键。结果未知按[恢复规则](../protocol.md#写入记录与恢复)最多重放一次原请求。无权或归档停止，409 保留草稿并重读；成功后核对当前对象。

<!-- contract-operation: developerUpdateTestCase; sha256: eea5cb29a67b3acb3ff437b6b0e37229e5817691b30ce42adaa574181bce5772; source: server/openapi.json; checked: 2026-11-24 -->
