# 更新选定本人任务状态

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/state",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "expectedVersion": "{{taskVersion}}",
    "requirementVersion": "{{requirementVersion}}",
    "sources": "{{sources}}",
    "idempotencyKey": "{{idempotencyKey}}",
    "to": "{{to}}",
    "blockedReason": "{{blockedReason}}"
  }
}
```

参数来源

- `taskVersion` 最新 get-task 的 data.task.version，保存方案后须重读再取。
- `requirementVersion / sources` 关联需求当前版本与已实际采用 PRD 修订数组；无关联才 null 与 []，不以省略绕过来源校验。
- `to / blockedReason` 已授权动作仅 todo/in_progress/blocked；blocked 必须有实际非空原因，其他动作 blockedReason=null。

## 调用前

当前任务负责人且可写；expectedVersion 来自最新 task.version；有关联需求时必须 requirementVersion=当前需求版本，不能省略为null；无关联才null且sources为空。开始 in_progress 前独立方案必须 ready。to 仅 todo/in_progress/blocked，阻塞需原因。

## 请求字段

- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)
- `expectedVersion` 必填 integer，最小 0
- `requirementVersion` 可选 integer / null，最小 0；默认 `null`
- `sources` 可选 `array<object>`，最多项 100
- `sources[].resourceId` 必填 string (uuid)
- `sources[].contentRevision` 必填 integer，最小 0；不含最小值
- `idempotencyKey` 必填 string，正则 `^[\x21-\x7e]{1,64}$`
- `to` 必填 string，枚举 "todo", "in_progress", "blocked"
- `blockedReason` 可选 string / null，最少字符 1；最多字符 10000；默认 `null`

## 成功数据与后续操作

`data` 字段

- `task` object；字段：id, version, updatedAt, status, iterationId, blockedReason
- `commentId` string / null (uuid)
- `appliedVersion` integer
- `replayed` boolean

返回 task、commentId、appliedVersion、replayed；task 仅含 id/version/updatedAt/status/iterationId/blockedReason，完整详情按需读取 get-task；读取当前 task，不把原 appliedVersion 当最新状态。关联需求已取消时禁止进入 in_progress，仍可记录阻塞或退回待办。不能通过该接口任意取消/重开/完成；完成走 complete-task。资料 sources≤100，均为已读真实修订。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
