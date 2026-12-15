# 按对象读取状态历史

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/status-history/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "documentType": "{{documentType}}",
    "documentId": "{{documentId}}",
    "limit": 20,
    "cursor": "{{cursor}}",
    "projectId": "{{projectId}}"
  }
}
```

参数来源

- `documentType / documentId` 已选 requirement/task/defect 类型和对应真实 ID；只有当前流程确需历史时调用。

## 调用前

documentType 仅 requirement/task/defect，按选定对象查询。

## 请求字段

- `documentType` 必填 string，枚举 "requirement", "task", "defect"
- `documentId` 必填 string (uuid)
- `limit` 可选 integer，最小 1；最大 100；默认 `20`
- `cursor` 可选 string，最多字符 2048
- `projectId` 必填 string (uuid)

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, fromStatus, toStatus, actor, createdAt
- `total` integer
- `pageInfo` object；字段：nextCursor, hasMore

items/total/pageInfo 是状态迁移历史，不等于正文版本历史或通用请求提交回执；不能用缺少历史证明未知写入未发生。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
