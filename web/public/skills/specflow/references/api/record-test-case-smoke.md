# 回写用例冒烟结论

- 方法与路径：`POST /api/developer/test-cases/smoke-status`
- operationId：`developerTestCaseSmoke`
- 性质：幂等业务写入；使用开发者 accessToken。

## 固定请求模板

按 [填值规则](../request-building.md) 替换占位符。version 为整数，data 为原生对象；idempotencyKey 为 1～64 个可见 ASCII 字符。

```json
{
  "method": "POST",
  "path": "/api/developer/test-cases/smoke-status",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "caseId": "{{caseId}}",
    "data": {
      "version": "{{version}}",
      "status": "{{status}}",
      "note": "{{note}}"
    },
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

## 状态与说明

| status | 使用条件 | note |
| --- | --- | --- |
| `pending`（待冒烟） | 用户明确要求重置 | 省略 |
| `passed`（自测通过） | 接通实际依赖并验证选定范围内的关键流程及结果 | 省略 |
| `mock_passed`（Mock 通过） | 替代部分依赖，仍验证了关键流程及结果 | 必填，写明替代项及已验证结果 |
| `failed`（自测失败） | 实际观察到关键结果不符预期 | 必填，写明失败步骤及差异 |
| `blocked`（验证受阻） | 环境、权限、数据或外部依赖使关键步骤或结果无法验证 | 必填，写明阻塞点和继续条件 |

说明去掉首尾空白后为 1～1000 字符，记录必要证据，无需附带长日志或敏感数据。补充说明时提交完整新说明及当前状态。项目须可写、需求未取消、用例有效。成功 data 为完整用例详情，含 `smokeStatus` 和 `smokeNote`，正式测试状态独立。状态和说明同事务保存并审计。

## 回查与恢复

只登记已有冒烟结果时核对原环境、步骤和采用来源，直接提交已确认的观察结果及必要说明。提交时使用本次验证依据的用例 version；发现版本或采用来源变化时保留结论草稿并重新核对。未知结果沿用原身份、参数和键恢复。成功后按用例 ID 回读当前值；历史幂等回执仅证明原请求返回。详见 [通用协议](../protocol.md)。

<!-- contract-operation: developerTestCaseSmoke; sha256: 78f77a7a1abc5ab53bc953af1e4a6eb36ecb203c420064d20d5f35d20f720fc9; source: server/openapi.json; checked: 2026-11-24 -->
