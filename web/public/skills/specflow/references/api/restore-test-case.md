# 确认后恢复测试用例

幂等业务写入。

## 固定请求模板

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

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，409 保留草稿并重读。
