# 跨项目查询本人待处理缺陷

只读。

## 固定请求模板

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

参数来源

- `status` 用户明确指定时用状态字符串数组；未指定时省略，由服务端根据是否给定 code 选择状态范围，不添加 projectId。

## 调用前

组织来自 Token，自动覆盖本人有权活动项目；不接受 projectId、其他人员过滤。未指定缺陷时先读此接口。

## 请求字段

- `code` 可选 string，完整业务编号，最多 32 字符，等值匹配
- `status` 可选 `array<string>`，最少项 1；最多项 6
- `limit` 可选 integer，最小 1；最大 50；默认 `20`
- `cursor` 可选 string，最多字符 2048

## 成功数据与后续操作

`data` 字段

- `items` `array<object>`；元素字段：id, code, projectId, title, status, scene, category, severity, priority, version, updatedAt, requirementCodeSnapshot, requirementTitleSnapshot, projectKey, projectName
- `total` integer
- `statuses` `array<string>`
- `pageInfo` object；字段：hasMore, nextCursor

不传 code 和 status 时默认 reported/in_progress/waiting_design/reopened。传完整 code 可查询有权活动项目中本人的全部缺陷状态；显式 status 仍须同时满足。items 含 defect id、projectId、编码、状态、场景（online 线上 / offline 线下）、严重度、优先级和版本；多候选按已授权范围选择，再 get-defect。查询不授权自动修复全部。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
