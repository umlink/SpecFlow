# 确认后停用测试用例

幂等业务写入。

## 固定请求模板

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

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，409 保留草稿并重读。
