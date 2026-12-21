# 批量导入增量任务

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/tasks",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "sourceVersion": "{{sourceVersion}}",
    "treeVersion": "{{treeVersion}}",
    "sources": "{{sources}}",
    "expectedTasks": "{{expectedTasks}}",
    "tasks": "{{tasks}}",
    "confirmCompletedRequirement": "{{confirmCompletedRequirement}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

参数来源

- `sourceVersion` [同步](sync-requirement.md)的 current.requirementVersion，分页时取同一次完整读取的 data.requirement.version。
- `treeVersion` 同次同步的 current.treeVersion，分页时取 data.prds.treeVersion，跨页一致。即使未采用文件也传，缺失先重读。
- `sources` 已实际读取采用的 PRD 修订数组 [{resourceId,contentRevision}]，去重；明确未采用文件才为 []。
- `expectedTasks` 完整关联任务（含取消）的实际 [{id,version}] 数组，只有全量结果确实为空才为 []。
- `tasks` 当前批次获授权的 1～8 项任务原生数组，嵌套字段用下方字段说明；不能使用其他批次内容。
- `confirmCompletedRequirement` 普通需求为 false；已完成需求仅在说明影响且用户明确同意后为 true。

## 调用前

复用同次同步或完整分页结果，核实需求、采用 PRD 及所有关联任务（含取消），expectedTasks 精确包含各 id/version；只有真实空集合才传 []。服务端在锁定需求后比对 treeVersion，目录变化时重新核对相关资料。仅旧客户端省略时不检查目录版本。sources 只记录已读 PRD 修订且不得重复。按[自动开发授权](../execution.md#自动开发授权)或用户确认的具体增量清单提交；取消需求拒绝，已完成需求需说明影响后明确同意才设 confirmCompletedRequirement=true。

## 请求字段

- `projectId` 必填 string (uuid)
- `requirementId` 必填 string (uuid)
- `sourceVersion` 必填 integer，最小 0
- `treeVersion` 可选 integer，最小 0，新版规划必传，旧请求恢复保留原参。
- `sources` 可选 `array<object>`，最多项 50
- `sources[].resourceId` 必填 string (uuid)
- `sources[].contentRevision` 必填 integer，最小 0；不含最小值
- `expectedTasks` 必填 `array<object>`，最多项 1000
- `expectedTasks[].id` 必填 string (uuid)
- `expectedTasks[].version` 必填 integer，最小 0
- `tasks` 必填 `array<object>`，最少项 1；最多项 8
- `tasks[].title` 必填 string，最少字符 1；最多字符 200
- `tasks[].descriptionMd` 可选 string / null，默认 `null`
- `tasks[].priority` 可选 string，枚举 "P0", "P1", "P2", "P3"；默认 `"P2"`
- `tasks[].estimateHours` 必填 十进制字符串，0.5～16 小时，最多两位小数
- `tasks[].assignment` 可选 string，枚举 "unassigned", "me"；默认 `"unassigned"`
- `confirmCompletedRequirement` 可选 boolean，默认 `false`
- `idempotencyKey` 必填 string，正则 `^[\x21-\x7e]{1,64}$`

## 成功数据与后续操作

`data` 字段

- `createdTasks` `array<object>`；元素字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, parentTaskId, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason
- `replayed` boolean

每批1～8项，已有任务（含取消）与本批新增合计≤1000，sources≤50，整份输入≤100 KiB；任务默认 todo、迭代继承需求、指派仅 me/unassigned，估算必填，使用 0.5～16 的十进制字符串。data.createdTasks 是创建快照，replayed 标明重放；按 ID 回读核对创建结果：一次同步覆盖本批所有 ID，需详情时只读对应任务。下一批复用这次完整回读，先按[规划流程](../plan.md)核对额外变化和剩余缺口，再保存该批参数，不保证跨批原子性。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
