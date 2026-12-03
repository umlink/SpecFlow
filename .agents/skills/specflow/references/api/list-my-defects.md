# 跨项目查询本人待处理缺陷

- 方法与路径：`POST /api/developer/defects/query`
- operationId：`developerMyDefects`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，只发送业务参数。

```json
{
  "method": "POST",
  "path": "/api/developer/defects/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "code": "{{code}}",
    "status": "{{status}}",
    "limit": 20,
    "cursor": "{{cursor}}"
  }
}
```

通用变量见[固定来源](../request-building.md#常用值的固定来源)。本接口另需：

| 变量   | 固定取值来源与缺失处理                                                                         |
| ------ | ---------------------------------------------------------------------------------------------- |
| status | 用户明确指定时用状态字符串数组；未指定时省略，由服务端根据是否给定 code 选择状态范围，不添加 projectId。 |

## 调用前

组织来自 Token，自动覆盖本人有权活动项目；不接受 projectId、其他人员过滤。未指定缺陷时先读此接口。

## 请求字段

| 字段   | 必填 | 类型          | 限制/默认                  |
| ------ | ---- | ------------- | -------------------------- |
| code | 否 | string | 完整业务编号，最多 32 字符，等值匹配 |
| status | 否   | array<string> | 最少项 1；最多项 6         |
| limit  | 否   | integer       | 最小 1；最大 50；默认 `20` |
| cursor | 否   | string        | 最多字符 2048              |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `items`    | array<object>；元素字段：id, code, projectId, title, status, scene, category, severity, priority, version, updatedAt, requirementCodeSnapshot, requirementTitleSnapshot, projectKey, projectName |
| `total`    | integer                                                                                                                                                                                          |
| `statuses` | array<string>                                                                                                                                                                                    |
| `pageInfo` | object；字段：hasMore, nextCursor                                                                                                                                                                |

不传 code 和 status 时默认 reported/in_progress/waiting_design/reopened。传完整 code 可查询有权活动项目中本人的全部缺陷状态；显式 status 仍须同时满足。items 含 defect id、projectId、编码、状态、场景（online 线上 / offline 线下）、严重度、优先级和版本；多候选按已授权范围选择，再 get-defect。查询不授权自动修复全部。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerMyDefects; sha256: d0a680716d32f146c4cf604a88c4d463888d985d9bbd98643dc50a6b63aaf125; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-12-03 -->
