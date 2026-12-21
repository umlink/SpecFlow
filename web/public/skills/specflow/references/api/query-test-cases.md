# 查询测试用例

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "query": {
      "requirementId": "{{requirementId}}",
      "businessModuleId": "{{businessModuleId}}",
      "assigneeId": "{{assigneeId}}",
      "state": "{{state}}",
      "method": "{{method}}",
      "priority": "{{priority}}",
      "code": "{{code}}",
      "executionStatus": "{{executionStatus}}",
      "smokeStatus": "{{smokeStatus}}",
      "limit": "{{limit}}",
      "cursor": "{{cursor}}"
    }
  }
}
```

## 来源、约束与结果

普通浏览 limit=20；需要完整覆盖分析或筛选全部匹配用例时 limit=100，按页筛选摘要，仅查必要详情。用户指定页大小优先，续页保持一致。query 为原生对象，可用 requirementId、businessModuleId、assigneeId、state(active/retired)、method(api/browser/script/manual)、priority(P0～P3)、code、executionStatus(pending/passed/failed)、limit(1～100)、cursor。未用过滤删除；第一页删除 cursor。生成覆盖分析时只限定同一 requirementId，含启用和停用；按 pageInfo.nextCursor 续页至 hasMore=false。data 含 items、total、pageInfo，items 是摘要，比较实际步骤须读取详情。仅有项目实时访问的用户可读，不能跨项目使用游标。

冒烟查询可加 `smokeStatus`（pending/passed/mock_passed/failed/blocked）。列表提供业务模块、负责人、`version`、`executionStatus` 和 `smokeStatus` 等摘要。按 ID 读取[用例详情](get-test-case.md)取得用例依据、执行步骤及 `smokeNote`。正式执行摘要保存在执行审计中。

## 恢复

仅查询允许按通用协议有界重试。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。
