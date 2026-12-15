# 查询本人项目任务

只读。

## 固定请求模板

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

参数来源

- `status / iterationId / requirementId` 本次已明确过滤，未指定分别删除；status 是单一字符串，不是数组。

## 调用前

仅本人；status 是单个状态值，不是数组。不传 code 和 status 时返回推荐工作集。传完整 code 可查询当前项目内本人任务的所有状态；显式 status、迭代和需求筛选仍需同时满足。

## 请求字段

- `projectId` 必填 string (uuid)
- `iterationId` 可选 string (uuid)
- `requirementId` 可选 string (uuid)
- `code` 可选 string，完整业务编号，最多 32 字符，等值匹配
- `status` 可选 string，枚举 "todo", "in_progress", "blocked", "done", "cancelled"
- `limit` 可选 integer，最小 1；最大 100；默认 `20`
- `cursor` 可选 string，最多字符 2048

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, code, title, status, priority, iterationId, requirementId, version, updatedAt, needsClarification
- `total` integer
- `pageInfo` object；字段：hasMore, nextCursor
- `groupBy` string
- `readOnly` boolean

按 items/pageInfo 读取。needsClarification 表示关联需求存在尚未登记结论的问题；详情中按问题核对受影响的任务范围，不能据此擅自推进。选择任务后读 get-task/get-technical-plan。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
