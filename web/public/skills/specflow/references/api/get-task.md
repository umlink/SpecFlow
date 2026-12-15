# 读取任务上下文

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/context",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "includeRelatedTasks": false
  }
}
```

参数来源

- `includeRelatedTasks` 默认 false；需要全量规划时改走 get-requirement 的任务分页，避免单任务读取加载无关任务。

## 调用前

taskId 来自真实任务。读取不限于本人，写入仅限本人负责的任务。

## 请求字段

- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)
- `includeRelatedTasks` 可选 boolean

## 成功数据与后续操作

`data` 字段

- `task` object；字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, parentTaskId, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason
- `requirement` object / null；字段：requirement, iteration, prds, tasks, relatedTasksIncluded, prototypes, otherAttachmentsRead, readOnly
- `iteration` object / null；字段：id, code, name, goalMd, status, version
- `availableActions` `array<string>`
- `readOnly` boolean

关联需求已取消时仅保留阻塞或退回待办，不保存新方案、不进入进行中、不完成。其余仅本人可写的进行中任务返回 `complete_my_task`。待办和阻塞任务可先按授权更新状态。可用动作不能代替完成时的方案和验收检查。

消费路径：用 `task.assignee?.id` 核对当前负责人，用 `task.id/version/requirementId` 固定目标；`requirement` 可为 null，有关联时从 `requirement.requirement` 读取该需求正文和版本。不能将 `readOnly=true` 或缺少允许动作的详情当作写入授权。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。

任务负责人的 `assignee` 摘要包含成员 ID、显示名和头像地址。关联需求中的资料目录和任务摘要见[需求上下文](get-requirement.md)。
