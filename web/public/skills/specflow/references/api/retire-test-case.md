# 确认后停用测试用例

- 方法与路径：`POST /api/developer/test-cases/retire`
- operationId：`developerRetireTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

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

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerRetireTestCase; sha256: e596fd8564ff6fc15c1e2cf66b02e642c559029cc319fc27cda450ec5775cefc; source: server/openapi.json; checked: 2026-11-24 -->
