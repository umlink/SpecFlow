# 跨项目查询本人待处理缺陷

- 方法与路径：`POST /api/developer/defects/query`
- operationId：`developerMyDefects`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

组织来自 Token，自动覆盖本人有权活动项目；不接受 projectId、其他人员过滤。未指定缺陷时先读此接口。

## 请求字段

| 字段   | 必填 | 类型          | 限制/默认                  |
| ------ | ---- | ------------- | -------------------------- |
| status | 否   | array<string> | 最少项 1；最多项 6         |
| limit  | 否   | integer       | 最小 1；最大 50；默认 `20` |
| cursor | 否   | string        | 最多字符 2048              |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "limit": 20
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`    | array<object>；元素字段：id, code, projectId, title, status, severity, priority, version, updatedAt, requirementCodeSnapshot, requirementTitleSnapshot, iterationNameSnapshot, projectKey, projectName |
| `total`    | integer                                                                                                                                                                                                |
| `statuses` | array<string>                                                                                                                                                                                          |
| `pageInfo` | object；字段：hasMore, nextCursor                                                                                                                                                                      |

默认 reported/in_progress/waiting_design/reopened，不含已修复/关闭；status 可显式提供状态数组。items 含 defect id、projectId、编码、状态、严重度、优先级和版本；多候选按已授权范围选择，再 get-defect。查询不授权自动修复全部。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerMyDefects; sha256: 068ada4c1b96bf04a181684a546b8c379d8a1d81787a2a11ed98f0ecadc8a067; source: server/openapi.json; checked: 2026-11-11 -->
