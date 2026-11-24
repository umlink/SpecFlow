# 查询测试用例

- 方法与路径：`POST /api/developer/test-cases/query`
- operationId：`developerTestCases`
- 性质：只读；使用开发者 accessToken，服务端实时复核访问与对象规则。

## 固定请求模板

按 [填值规则](../request-building.md) 替换原生值；projectId及对象ID均来自明确目标/实际读取，version是非负整数，稳定键为1～64个可见ASCII字符。删除未使用的可选字段；steps为原生数组，data/query/sources为原生对象，不把它们编码成字符串。不能直接发送占位符。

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
      "limit": 20,
      "cursor": "{{cursor}}"
    }
  }
}
```

## 来源、约束与结果

query 为原生对象，可用 requirementId、businessModuleId、assigneeId、state(active/retired)、method(api/browser/script/manual)、priority(P0～P3)、code、executionStatus(pending/passed/failed)、limit(1～100)、cursor。未用过滤删除；第一页删除 cursor。生成覆盖分析时只限定同一 requirementId，含启用和停用；按 pageInfo.nextCursor 续页至 hasMore=false。data 含 items、total、pageInfo，items 是摘要，比较实际步骤须读取详情。仅有项目实时访问的用户可读，不能跨项目使用游标。

冒烟查询可加 `smokeStatus`（pending/passed/mock_passed/failed/blocked）。列表提供业务模块、负责人、`version`、`executionStatus` 和 `smokeStatus` 等摘要。按 ID 读取[用例详情](get-test-case.md)取得用例依据、执行步骤及 `smokeNote`。正式执行摘要保存在执行审计中。

## 恢复

仅查询允许按通用协议有界重试。 无权/归档停止，409保留草稿并核对实际来源，不自动扩权或改规则。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerTestCases; sha256: 233c49e77b82aba4a44d7f59f8f0b6a4f5e60b4fe170d2c9166b4c3ba7b0ca7c; source: server/openapi.json; checked: 2026-11-24 -->
