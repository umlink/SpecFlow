# 读取任务上下文

- 方法与路径：`POST /api/developer/tasks/context`
- operationId：`developerTaskContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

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

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                | 固定取值来源与缺失处理                                                                  |
| ------------------- | --------------------------------------------------------------------------------------- |
| includeRelatedTasks | 默认 false；需要全量规划时改走 get-requirement 的任务分页，避免单任务读取加载无关任务。 |

## 调用前

taskId 来自真实任务，读取不限于本人但写入仅本人负责人。需要完整规划时改读关联 get-requirement 并续齐任务页。

## 请求字段

| 字段                | 必填 | 类型          | 限制/默认  |
| ------------------- | ---- | ------------- | ---------- |
| projectId           | 是   | string (uuid) | 见业务规则 |
| taskId              | 是   | string (uuid) | 见业务规则 |
| includeRelatedTasks | 否   | boolean       | 见业务规则 |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段          | 结构                                                                                                                                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`             | object；字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `requirement`      | object / null；字段：requirement, iteration, prds, tasks, relatedTasksIncluded, prototypes, otherAttachmentsRead, readOnly                                                                                                                          |
| `iteration`        | object / null；字段：id, code, name, goalMd, status, version                                                                                                                                                                                        |
| `availableActions` | array<string>                                                                                                                                                                                                                                       |
| `readOnly`         | boolean                                                                                                                                                                                                                                             |

返回 task、关联 requirement/iteration、availableActions 和 readOnly。任务字段取 task.version；关联需求字段取 requirement.requirement.version。availableActions 表达服务端当前允许动作，不允许根据旧角色推断。读取全部关联任务不是执行单任务的默认要求。

消费路径：用 `task.assignee?.id` 核对当前负责人，用 `task.id/version/requirementId` 固定目标；`requirement` 可为 null，有关联时从 `requirement.requirement` 读取该需求正文和版本。不能将 `readOnly=true` 或缺少允许动作的详情当作写入授权。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

任务负责人的 `assignee` 摘要包含成员 ID、显示名和头像地址。关联需求中的资料目录和任务摘要见[需求上下文](get-requirement.md)。

<!-- contract-operation: developerTaskContext; sha256: 9ba52fcdb16c6ba42127fc65ac70f885a3d0e725cd5c57de15b3998980fcb769; source: server/openapi.json; checked: 2026-11-24 -->
