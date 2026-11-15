# 更新选定本人任务状态

- 方法与路径：`POST /api/developer/tasks/state`
- operationId：`developerUpdateMyTask`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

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

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                         | 固定取值来源与缺失处理                                                                           |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| taskVersion                  | 最新 get-task 的 data.task.version，保存方案后须重读再取。                                       |
| requirementVersion / sources | 关联需求当前版本与已实际采用 PRD 修订数组；无关联才 null 与 []，不以省略绕过来源校验。           |
| to / blockedReason           | 已授权动作仅 todo/in_progress/blocked；blocked 必须有实际非空原因，其他动作 blockedReason=null。 |

## 调用前

当前任务负责人且可写；expectedVersion 来自最新 task.version；有关联需求时必须 requirementVersion=当前需求版本，不能省略为null；无关联才null且sources为空。开始 in_progress 前独立方案必须 ready。to 仅 todo/in_progress/blocked，阻塞需原因。

## 请求字段

| 字段                      | 必填 | 类型           | 限制/默认                               |
| ------------------------- | ---- | -------------- | --------------------------------------- |
| projectId                 | 是   | string (uuid)  | 见业务规则                              |
| taskId                    | 是   | string (uuid)  | 见业务规则                              |
| expectedVersion           | 是   | integer        | 最小 0                                  |
| requirementVersion        | 否   | integer / null | 最小 0；默认 `null`                     |
| sources                   | 否   | array<object>  | 最多项 100                              |
| sources[].resourceId      | 是   | string (uuid)  | 见业务规则                              |
| sources[].contentRevision | 是   | integer        | 最小 0；不含最小值                      |
| idempotencyKey            | 是   | string         | 正则 `^[\x21-\x7e]{1,64}$`              |
| to                        | 是   | string         | 枚举 "todo", "in_progress", "blocked"   |
| blockedReason             | 否   | string / null  | 最少字符 1；最多字符 10000；默认 `null` |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段        | 结构                                                                                                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`           | object；字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `commentId`      | string / null (uuid)                                                                                                                                                                                                                                |
| `appliedVersion` | integer                                                                                                                                                                                                                                             |
| `replayed`       | boolean                                                                                                                                                                                                                                             |

返回 task、commentId、appliedVersion、replayed；读取当前 task，不把原 appliedVersion 当最新状态。不能通过该接口任意取消/重开/完成；完成走 complete-task。资料 sources≤100，均为已读真实修订。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerUpdateMyTask; sha256: 86c160bf4b1286379393b2c7361c06cc54176a41cd824b4552b712ffff7d6665; source: server/openapi.json; checked: 2026-11-11 -->
