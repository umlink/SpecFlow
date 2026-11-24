# 更新本人缺陷字段

已关闭缺陷的业务字段只读，须先在网页填写原因重开。

- 方法与路径：`POST /api/developer/defects/update`
- operationId：`developerUpdateDefect`
- 性质：非幂等版本写入；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

```json
{
  "method": "POST",
  "path": "/api/developer/defects/update",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "defectId": "{{defectId}}",
    "data": {
      "version": "{{version}}",
      "title": "{{title}}",
      "descriptionMd": "{{descriptionMd}}",
      "category": "{{category}}",
      "severity": "{{severity}}",
      "scene": "{{scene}}",
      "priority": "{{priority}}"
    }
  }
}
```

## 来源、约束与结果

仅当前仍指派本人缺陷允许编码助手更新。data仅允许version、title、descriptionMd、category、severity、scene、priority；version必填，其他只发送已确认差异。补选或修改类型使用 [缺陷类型](create-defect.md#缺陷类型) 的单个枚举值，省略时保留原值。状态、负责人、关联对象、来源和附件不在本入口中。先读取并展示确认后保存，成功data为详情，回读后结束，不自动开始修复。

本接口无幂等键，401/网络/超时未知结果均不自动重放；保留输入、恢复认证及核对实际数据，不能仅换version再提交。项目可写、实时当前负责人及版本复核在业务事务内执行。

改正文时先合并已有正文和本次确认的修改，按 [缺陷问题描述](../markdown.md#缺陷问题描述) 提交完整 descriptionMd。其他字段单独更新时省略正文。

## 恢复

此操作无幂等键，禁止自动重放；保留草稿与未知结果，核对后由用户确认后续具体操作。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerUpdateDefect; sha256: 8bb9fda23a720b1deacf798f784376dd6caf26a2ab663308b70171de4da6fa62; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
