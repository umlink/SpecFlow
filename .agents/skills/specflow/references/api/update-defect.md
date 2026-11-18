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
      "title": "{{title}}"
    }
  }
}
```

## 来源、约束与结果

仅当前仍指派本人缺陷允许编码助手更新。data仅允许version、title、descriptionMd、expectedMd、actualMd、reproStepsMd、environmentMd、severity、scene、priority；version必填，其他只发送已确认差异，字段约束见创建缺陷。状态、负责人、关联对象、来源和附件不在本入口中。先读取并展示确认后保存，成功data为详情，回读后结束，不自动开始修复。

本接口无幂等键，401/网络/超时未知结果均不自动重放；保留输入、恢复认证及核对实际数据，不能仅换version再提交。项目可写、实时当前负责人及版本复核在业务事务内执行。

## 恢复

此操作无幂等键，禁止自动重放；保留草稿与未知结果，核对后由用户确认后续具体操作。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerUpdateDefect; sha256: c89998cf2ece3c3098b3f9c5cae7a993037fe5bbcf025c2d9a720856f669e95e; source: server/openapi.json; checked: 2026-11-18 -->
