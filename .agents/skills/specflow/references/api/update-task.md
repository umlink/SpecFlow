# 更新本人任务字段

- 方法与路径：`POST /api/developer/tasks/update`
- operationId：`developerUpdateTask`
- 性质：非幂等版本写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/update",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "data": {
      "version": "{{version}}",
      "title": "{{title}}",
      "descriptionMd": "{{descriptionMd}}",
      "priority": "{{priority}}",
      "estimateHours": "{{estimateHours}}",
      "dueDate": "{{dueDate}}"
    }
  }
}
```

## 来源、约束与结果

仅当前仍指派本人任务可由编码助手更新。data仅允许version、title、descriptionMd、priority、estimateHours、dueDate；version必填，其他仅传用户确认的变化，字段约束见创建任务。未提供保留原字段，清空仅允许明确可null的字段。不能提交状态、负责人、需求/迭代归属、attachments或documents。先读取、展示差异并确认，成功 data 仅含 id/version/updatedAt 与本次更新的字段；未返回字段保持原值，需要完整上下文时回读 get-task。

本接口**没有幂等键**，不能自动重试，包括短期会话过期后的写请求重放；401先恢复认证再保留输入，未知结果读取并核对，不能仅据字段相符认定原请求成功。409保留草稿，重新确认差异和版本后才形成新操作。项目可写、现有任务业务约束照常生效。

## 恢复

此操作无幂等键，禁止自动重放；保留草稿与未知结果，核对后由用户确认后续具体操作。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerUpdateTask; sha256: 33a8f68bd25324aa9e888130263749236dc9e594d467c3a535c89546d84c6988; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
