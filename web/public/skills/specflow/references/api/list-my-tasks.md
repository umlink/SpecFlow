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
    "limit": "{{limit}}",
    "cursor": "{{cursor}}"
  }
}
```

参数来源

- `status / iterationId / requirementId` 本次已明确过滤，未指定分别删除；status 是单一字符串，不是数组。
- `limit` 默认 20。明确要求全量时用 100，续页不变。指定页大小优先，范围 1～100。

## 调用前

仅本人；status 是单个状态值，不是数组。不传 code 和 status 时返回推荐工作集。传完整 code 可查询当前项目内本人任务的所有状态；显式 status、迭代和需求筛选仍需同时满足。

“我的全部任务”用 status=all，“我的未完成任务”用 unfinished（todo、in_progress、blocked）。这两个筛选包含推荐范围外的本人任务，只有[兑换](exchange-token.md)返回 taskStatusScopes 时才传。未声明该能力时，“全部”分别查 todo、in_progress、blocked、done、cancelled，“未完成”仅查前三种状态，保持相同过滤条件，各自续页并按 ID 核对；有遗漏或跨状态重复时说明结果不完整。精确编号未指定状态时始终省略 status。

## 请求字段

- `projectId` 必填 string (uuid)
- `iterationId` 可选 string (uuid)
- `requirementId` 可选 string (uuid)
- `code` 可选 string，完整业务编号，最多 32 字符，等值匹配
- `status` 可选 string，枚举 "todo", "in_progress", "blocked", "done", "cancelled", "all", "unfinished"
- `limit` 可选 integer，最小 1；最大 100；默认 `20`
- `cursor` 可选 string，最多字符 2048

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, code, title, status, priority, iterationId, requirementId, version, updatedAt, needsClarification
- `total` integer
- `pageInfo` object；字段：hasMore, nextCursor
- `groupBy` string
- `readOnly` boolean

按 items/pageInfo 读取。needsClarification 表示关联需求存在尚未登记结论的问题；详情中按问题核对受影响的任务范围，不能据此擅自推进。摘要足以回答时结束，执行任务时按[开发步骤](../task.md#执行已有任务)读取。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
