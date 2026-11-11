# 读取任务上下文

- 方法与路径：`POST /api/developer/tasks/context`
- operationId：`developerTaskContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

taskId 来自真实任务，读取不限于本人但写入仅本人负责人。需要完整规划时改读关联 get-requirement 并续齐任务页。

## 请求字段

| 字段                | 必填 | 类型          | 限制/默认  |
| ------------------- | ---- | ------------- | ---------- |
| projectId           | 是   | string (uuid) | 见业务规则 |
| taskId              | 是   | string (uuid) | 见业务规则 |
| includeRelatedTasks | 否   | boolean       | 见业务规则 |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "taskId": "01900000-0000-7000-8000-000000000003",
  "includeRelatedTasks": false
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段          | 结构                                                                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`             | object；字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `requirement`      | object / null；字段：requirement, iteration, prds, tasks, relatedTasksIncluded, prototypes, otherAttachmentsRead, readOnly                                                                                                                          |
| `iteration`        | object / null；字段：id, code, name, goalMd, status, version                                                                                                                                                                                        |
| `availableActions` | array<string>                                                                                                                                                                                                                                       |
| `readOnly`         | boolean                                                                                                                                                                                                                                             |

返回 task、关联 requirement/iteration、availableActions 和 readOnly。任务字段取 task.version；关联需求字段取 requirement.requirement.version。availableActions 表达服务端当前允许动作，不允许根据旧角色推断。读取全部关联任务不是执行单任务的默认要求。

消费路径：用 `task.assignee?.id` 核对当前负责人，用 `task.id/version/requirementId` 固定目标；`requirement` 可为 null，有关联时从 `requirement.requirement` 读取该需求正文和版本。不能将 `readOnly=true` 或缺少允许动作的详情当作写入授权。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerTaskContext; sha256: 065572ce8fd4db6e0512ea08aaeb4d897565cf300cea905f24675698e291a956; source: server/openapi.json; checked: 2026-11-11 -->
