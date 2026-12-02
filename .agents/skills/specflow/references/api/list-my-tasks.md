# 查询本人项目任务

- 方法与路径：`POST /api/developer/tasks/query`
- operationId：`developerMyTasks`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "iterationId": "{{iterationId}}",
    "requirementId": "{{requirementId}}",
    "status": "{{status}}",
    "limit": 20,
    "cursor": "{{cursor}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                                 | 固定取值来源与缺失处理                                          |
| ------------------------------------ | --------------------------------------------------------------- |
| status / iterationId / requirementId | 本次已明确过滤，未指定分别删除；status 是单一字符串，不是数组。 |

## 调用前

仅本人；status 是单个状态值，不是数组。默认列表是推荐工作集，不能称为本人全部状态任务。

## 请求字段

| 字段          | 必填 | 类型          | 限制/默认                                                  |
| ------------- | ---- | ------------- | ---------------------------------------------------------- |
| projectId     | 是   | string (uuid) | 见业务规则                                                 |
| iterationId   | 否   | string (uuid) | 见业务规则                                                 |
| requirementId | 否   | string (uuid) | 见业务规则                                                 |
| status        | 否   | string        | 枚举 "todo", "in_progress", "blocked", "done", "cancelled" |
| limit         | 否   | integer       | 最小 1；最大 100；默认 `20`                                |
| cursor        | 否   | string        | 最多字符 2048                                              |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `items`    | array<object>；元素字段：id, code, title, status, priority, iterationId, requirementId, version, updatedAt, needsClarification |
| `total`    | integer                                                                                                                        |
| `pageInfo` | object；字段：hasMore, nextCursor                                                                                              |
| `groupBy`  | string                                                                                                                         |
| `readOnly` | boolean                                                                                                                        |

按 items/pageInfo 读取。needsClarification 表示关联需求存在尚未登记结论的问题；详情中按问题核对受影响的任务范围，不能据此擅自推进。选择任务后读 get-task/get-technical-plan。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerMyTasks; sha256: f16619b847268b8a508cd515aac0dc911ec88d65b4cb8a96fa09bb5403345a01; source: server/openapi.json; checked: 2026-11-11 -->
