# 查询项目需求

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "limit": "{{limit}}",
    "cursor": "{{cursor}}",
    "q": "{{q}}",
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

参数来源

- `limit` 默认 20，明确全量时用 100，优先采用用户指定的合法值。
- `q / code / status / priority / assigneeId / iterationId` 本次用户已明确筛选，未指定各自删除；code 是业务编码，其他 ID 不从名称猜测。
- `unassigned / unplanned` 此接口需要字符串 "true"/"false"，不是 JSON 布尔。unassigned 与 assigneeId、unplanned 与 iterationId 不能同时启用；无过滤时删除。

## 调用前

projectId 来自真实候选；业务编码 code 先精确查询解析为 UUID。过滤组合按现有 schema 发送，不从仓库名推断项目。

## 请求字段

- `projectId` 必填 string (uuid)
- `limit` 可选 integer，最小 1；最大 100；默认 `20`
- `cursor` 可选 string，最多字符 2048
- `q` 可选 string，最多字符 100
- `code` 可选 string，最多字符 32；正则 `^[A-Za-z][A-Za-z0-9_-]{0,15}-[RrTtIiDd]-[1-9]\d{0,9}$`
- `status` 可选 string，枚举 "draft", "confirmed", "in_progress", "done", "cancelled"
- `priority` 可选 string，枚举 "P0", "P1", "P2", "P3"
- `assigneeId` 可选 string (uuid)
- `unassigned` 可选 string，枚举 "true", "false"
- `iterationId` 可选 string (uuid)
- `unplanned` 可选 string，枚举 "true", "false"

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, status
- `total` integer
- `pageInfo` object；字段：nextCursor, hasMore

已知项目和需求编码时用 `code` 精确查询，命中后直接取该项 id。按名称定位用 `q`，结合 total 和同过滤分页判断候选；有多个可能对象时请用户选择。只问编码、标题等列表已有信息时直接回答，需要详细正文或 PRD 时再读 get-requirement。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
