# 确认后更新测试用例

- 方法与路径：`POST /api/developer/test-cases/update`
- operationId：`developerUpdateTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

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

data.version 取最新详情非负整数；其余字段只发用户确认的实际变化，允许 businessModuleId、assigneeId、title、priority、method、preconditionMd、basisText、steps，字段约束见创建接口。省略依据表示保留，明确清空传原生 `null`。单改依据只传 `version` 和 `basisText`，保留原始来源快照、正式测试结果及冒烟状态和说明。修改步骤、方法或前置条件会影响测试结果；保留未改步骤的 stepId。项目可写、需求未取消，同项目成员和模块关联实时验证。active/retired 均沿原规则可更新。409 保留草稿并重新比较，成功 data 为完整详情。删除后的旧更新重放返回 404。

## 恢复

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerUpdateTestCase; sha256: eea5cb29a67b3acb3ff437b6b0e37229e5817691b30ce42adaa574181bce5772; source: server/openapi.json; checked: 2026-11-24 -->
