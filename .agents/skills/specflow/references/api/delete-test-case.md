# 确认后永久删除用例

- 方法与路径：`POST /api/developer/test-cases/delete`
- operationId：`developerDeleteTestCase`
- 性质：幂等业务写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/delete",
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

仅此类对象开放本包永久删除。先读取并展示项目/需求、用例编码与标题、state、version及影响，用户逐项明确确认后提交。不可恢复，不级联其他对象；审计和来源快照保留。active和retired均允许，任何关联缺陷（包括已关闭）都返回409。不能通过自动删缺陷、解绑或换身份绕过。

只有创建者或项目管理者（组织Owner/Admin、有效项目管理员，或负责人ID及项目leader角色同时匹配）可操作；要求实时组织/项目资格、项目可写、需求未取消和版本匹配。服务端在同事务锁内复核并保护缺陷关联竞争。data.version取已确认详情的真实非负整数；idempotencyKey为这一次删除独立稳定键。

成功data={"deleted":true}；回读详情应为404。幂等重放仍重验实时项目写权限，返回同一用户同一操作的原删除结果，不重复审计；不能用重放删除后来其他对象。同键不同参数冲突。404本身不证明未知删除成功，未知时仅按协议原身份/原键恢复。

## 恢复

本操作支持稳定键；记录原身份、完整参数与键。未知结果按通用协议最多一次原请求恢复，不更换版本或键；成功后读取当前对象，原幂等快照不代表当前状态。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerDeleteTestCase; sha256: 2e3635c45a2c79056df42e13b55ca0a04daf603db209f3700528645ede4b4c65; source: server/openapi.json; checked: 2026-11-15 -->
