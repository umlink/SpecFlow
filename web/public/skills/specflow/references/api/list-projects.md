# 查询本人有权项目

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/projects/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "status": "active",
    "limit": 20,
    "cursor": "{{cursor}}"
  }
}
```

参数来源

- `status` 默认 active；只有用户明确要读归档项目时替换为 archived。

## 调用前

组织由身份决定；status 只能 active 或 archived，归档可读不表示可写。

## 请求字段

- `status` 可选 string，枚举 "active", "archived"；默认 `"active"`
- `limit` 可选 integer，最小 1；最大 50；默认 `20`
- `cursor` 可选 string，最多字符 2048

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, key, name, status, version, updatedAt, role, openTaskCount
- `total` integer
- `pageInfo` object；字段：hasMore, nextCursor
- `readOnly` boolean

data.items 是项目候选，含 id/key/name/status/version/role/openTaskCount；按 pageInfo 续页，多候选请用户选择，任务数只是提示。成功后按选择读取目标对象。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
