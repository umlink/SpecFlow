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
    "includeRelatedTasks": false,
    "execution": {
      "includePlan": "{{includePlan}}",
      "includeCodingRules": "{{includeCodingRules}}",
      "knownRequirementHash": "{{knownRequirementHash}}"
    }
  }
}
```

参数来源

- `includeRelatedTasks` 默认 false；需要全量规划时按[需求缓存](../cache.md)同步，避免单任务读取加载无关任务。

## 开发时合并读取

仅当前会话 capabilities 含 `taskContextSync` 且正在执行任务开发时传 execution。其他情况删除整个 execution，普通查看只读详情，旧服务开发按原顺序分次读取。不要额外探测。

- 开始或恢复时传 includePlan=true。服务端先取方案再读任务和需求，返回 plan 等同[方案查询](get-technical-plan.md)。核对 taskId 和 taskVersion 与本次任务一致；有冲突先重读比较。仍须在读完来源后独立核对方案指纹。其他节点省略 includePlan。
- 仅本节点需要[项目规则](get-project-coding-rules.md)且无可复用正文时传 includeCodingRules=true，用 codingRules 的 version 与 contentMd 完成该次核对，不重复查询。已有正文需核对版本时沿用原增量查询。
- 同一会话、平台、组织、本人、凭据、项目内，已知关联需求且持有任务详情返回的完整 requirement 原副本时，才传配对的 knownRequirementHash。首读省略摘要，后续开发回读可只传摘要，省略未使用的开关。不可混用整项同步、磁盘缓存或其他指纹，不自行计算。刷新或身份失效时丢弃。
- 返回完整 requirement 时按实际 ID 和 requirementHash 成对保留，校验与 task.requirementId 一致。requirement=null 时，task.requirementId 为空才是无关联；有关联则要求返回摘要与本次发送值一致且副本 ID 匹配，复用该副本。缺副本或摘要不符时去掉摘要仅补读一次任务详情，仍异常停止。任务、权限和动作始终取当前响应。命中不代表已审阅变化。
- 合并请求明确返回 413 时去掉 execution，按原顺序分次读取本次所需项，仅拆分一次。权限、身份或其他错误不触发拆分。

## 调用前

taskId 来自真实任务。读取不限于本人，写入仅限本人负责的任务。

## 请求字段

- `projectId` 必填 string (uuid)
- `taskId` 必填 string (uuid)
- `includeRelatedTasks` 可选 boolean
- `execution` 可选 object，子字段 includePlan、includeCodingRules 为可选 boolean，knownRequirementHash 为可选 64 位小写十六进制字符串

## 成功数据与后续操作

`data` 字段

- `task` object；字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, parentTaskId, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason
- `plan`、`codingRules` 按请求返回；`requirementHash` 仅在传 execution、有需求且不含关联任务分页时返回
- `requirement` object / null；字段：requirement, iteration, prds, tasks, relatedTasksIncluded, prototypes, otherAttachmentsRead, readOnly
- `iteration` object / null；字段：id, code, name, goalMd, status, version
- `availableActions` `array<string>`
- `readOnly` boolean

先按上方规则还原关联需求。关联需求已取消时仅保留阻塞或退回待办，不保存新方案、不进入进行中、不完成。其余仅本人可写的进行中任务返回 `complete_my_task`。待办和阻塞任务可先按授权更新状态。可用动作不能代替完成时的方案和验收检查。

消费路径：用 `task.assignee?.id` 核对当前负责人，用 `task.id/version/requirementId` 固定目标；`requirement` 可为 null，有关联时从 `requirement.requirement` 读取该需求正文和版本。不能将 `readOnly=true` 或缺少允许动作的详情当作写入授权。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。

任务负责人的 `assignee` 摘要包含成员 ID、显示名和头像地址。关联需求中的资料目录和任务摘要见[需求上下文](get-requirement.md)。
