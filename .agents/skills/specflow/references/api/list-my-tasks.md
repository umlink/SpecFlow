# 查询本人项目任务

- 方法与路径：`POST /api/developer/tasks/query`
- operationId：`developerMyTasks`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，只发送业务参数。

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
    "code": "{{code}}",
    "status": "{{status}}",
    "limit": 20,
    "cursor": "{{cursor}}"
  }
}
```

通用变量见[固定来源](../request-building.md#常用值的固定来源)。本接口另需：

| 变量                                 | 固定取值来源与缺失处理                                          |
| ------------------------------------ | --------------------------------------------------------------- |
| status / iterationId / requirementId | 本次已明确过滤，未指定分别删除；status 是单一字符串，不是数组。 |

## 调用前

仅本人；status 是单个状态值，不是数组。不传 code 和 status 时返回推荐工作集。传完整 code 可查询当前项目内本人任务的所有状态；显式 status、迭代和需求筛选仍需同时满足。

## 请求字段

| 字段          | 必填 | 类型          | 限制/默认                                                  |
| ------------- | ---- | ------------- | ---------------------------------------------------------- |
| projectId     | 是   | string (uuid) | 见业务规则                                                 |
| iterationId   | 否   | string (uuid) | 见业务规则                                                 |
| requirementId | 否   | string (uuid) | 见业务规则                                                 |
| code | 否 | string | 完整业务编号，最多 32 字符，等值匹配 |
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

<!-- contract-operation: developerMyTasks; sha256: 119418bbc3f45ab13522c94dbdf0c7c670b4251ce01f60c605394e7f77b19fd5; source: server/openapi.json; checked: 2026-12-03 -->
