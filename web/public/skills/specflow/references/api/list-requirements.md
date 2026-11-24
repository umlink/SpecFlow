# 查询项目需求

- 方法与路径：`POST /api/developer/requirements/query`
- operationId：`developerRequirements`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "limit": 20,
    "cursor": "{{cursor}}",
    "q": "{{q}}",
    "labelId": "{{labelId}}",
    "code": "{{code}}",
    "status": "{{status}}",
    "priority": "{{priority}}",
    "assigneeId": "{{assigneeId}}",
    "unassigned": "{{unassigned}}",
    "iterationId": "{{iterationId}}",
    "unplanned": "{{unplanned}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                                                              | 固定取值来源与缺失处理                                                                                                           |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| q / code / labelId / status / priority / assigneeId / iterationId | 本次用户已明确筛选，未指定各自删除；code 是业务编码，其他 ID 不从名称猜测。                                                      |
| unassigned / unplanned                                            | 此接口需要字符串 "true"/"false"，不是 JSON 布尔。unassigned 与 assigneeId、unplanned 与 iterationId 不能同时启用；无过滤时删除。 |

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

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `items`    | array<object>；元素字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, labels, status |
| `total`    | integer                                                                                                                                                          |
| `pageInfo` | object；字段：nextCursor, hasMore                                                                                                                                |

已知项目和需求编码时用 `code` 精确查询，命中后直接取该项 id。按名称定位用 `q`，结合 total 和同过滤分页判断候选；有多个可能对象时请用户选择。只问编码、标题等列表已有信息时直接回答，需要详细正文或 PRD 时再读 get-requirement。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerRequirements; sha256: f81e2342c49d20f1c2c6ab3ef8f596939dd670e1d0b3f3e247e796195038ca47; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
