# 查询项目需求

- 方法与路径：`POST /api/developer/requirements/query`
- operationId：`developerRequirements`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

projectId 来自真实候选；业务编码 code 先精确查询解析为 UUID。过滤组合按现有 schema 发送，不从仓库名推断项目。

## 请求字段

| 字段        | 必填 | 类型          | 限制/默认                                                                 |
| ----------- | ---- | ------------- | ------------------------------------------------------------------------- |
| projectId   | 是   | string (uuid) | 见业务规则                                                                |
| limit       | 否   | integer       | 最小 1；最大 100；默认 `20`                                               |
| cursor      | 否   | string        | 最多字符 2048                                                             |
| q           | 否   | string        | 最多字符 100                                                              |
| labelId     | 否   | string (uuid) | 见业务规则                                                                |
| code        | 否   | string        | 最多字符 32；正则 `^[A-Za-z][A-Za-z0-9_-]{0,15}-[RrTtIiDd]-[1-9]\d{0,9}$` |
| status      | 否   | string        | 枚举 "draft", "confirmed", "in_progress", "done", "cancelled"             |
| priority    | 否   | string        | 枚举 "P0", "P1", "P2", "P3"                                               |
| assigneeId  | 否   | string (uuid) | 见业务规则                                                                |
| unassigned  | 否   | string        | 枚举 "true", "false"                                                      |
| iterationId | 否   | string (uuid) | 见业务规则                                                                |
| unplanned   | 否   | string        | 枚举 "true", "false"                                                      |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "limit": 20
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`    | array<object>；元素字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, labels, status |
| `total`    | integer                                                                                                                                                          |
| `pageInfo` | object；字段：nextCursor, hasMore                                                                                                                                |

读取 items、total、pageInfo，继续同过滤分页；需求编号/标题不保证唯一，不擅自选近似项。详情与 PRD 必须再读 get-requirement。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerRequirements; sha256: f4e595405b66133e8e807ab45257997a341c4d40fe64f2cc2228f419e08d173c; source: server/openapi.json; checked: 2026-11-11 -->
