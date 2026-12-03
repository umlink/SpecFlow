# 确认后恢复测试用例

- 方法与路径：`POST /api/developer/test-cases/restore`
- operationId：`developerRestoreTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，省略未用可选字段。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/restore",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "caseId": "{{caseId}}",
    "data": {
      "version": "{{version}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 来源、约束与结果

展示用例及恢复效果，用户明确确认后提交最新version。项目可写、需求未取消且启用数未达200；state=active，executionStatus重置pending。已启用再次新操作返回409。成功data为完整详情，回读当前状态。

## 恢复

写前记录身份、原参和键。结果未知按[恢复规则](../protocol.md#写入记录与恢复)最多重放一次原请求。无权或归档停止，409 保留草稿并重读；成功后核对当前对象。

<!-- contract-operation: developerRestoreTestCase; sha256: 8a5696af88e8fcaace323d7c3c012bf6fd3ac7a6f77ba84301147044e97aa763; source: server/openapi.json; checked: 2026-11-24 -->
