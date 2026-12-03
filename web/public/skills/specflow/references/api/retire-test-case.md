# 确认后停用测试用例

- 方法与路径：`POST /api/developer/test-cases/retire`
- operationId：`developerRetireTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，省略未用可选字段。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/retire",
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

展示用例及停用效果，用户明确确认后提交最新version。仅项目可写且需求未取消时允许；停用保留对象、步骤和来源，state=retired，executionStatus重置pending。已停用再次新操作返回409，成功data为完整详情。停用不是永久删除。

## 恢复

写前记录身份、原参和键。结果未知按[恢复规则](../protocol.md#写入记录与恢复)最多重放一次原请求。无权或归档停止，409 保留草稿并重读；成功后核对当前对象。

<!-- contract-operation: developerRetireTestCase; sha256: e596fd8564ff6fc15c1e2cf66b02e642c559029cc319fc27cda450ec5775cefc; source: server/openapi.json; checked: 2026-11-24 -->
