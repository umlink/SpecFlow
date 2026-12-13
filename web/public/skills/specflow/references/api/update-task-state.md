# 更新选定本人任务状态

- 方法与路径：`POST /api/developer/tasks/state`
- operationId：`developerUpdateMyTask`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，只发送业务参数。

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

通用变量见[固定来源](../request-building.md#常用值的固定来源)。本接口另需：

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
| `task`           | object；字段：id, version, updatedAt, status, iterationId, blockedReason |
| `commentId`      | string / null (uuid)                                                                                                                                                                                                                                |
| `appliedVersion` | integer                                                                                                                                                                                                                                             |
| `replayed`       | boolean                                                                                                                                                                                                                                             |

返回 task、commentId、appliedVersion、replayed；task 仅含 id/version/updatedAt/status/iterationId/blockedReason，完整详情按需读取 get-task；读取当前 task，不把原 appliedVersion 当最新状态。关联需求已取消时禁止进入 in_progress，仍可记录阻塞或退回待办。不能通过该接口任意取消/重开/完成；完成走 complete-task。资料 sources≤100，均为已读真实修订。

## 失败与恢复

写前记录身份、原参、键及授权。结果未知按[恢复规则](../protocol.md#写入记录与恢复)在有效窗口最多重放一次原请求。冲突保留草稿并重读；成功后核对当前对象。

<!-- contract-operation: developerUpdateMyTask; sha256: a8f704c4c40c2069a850a4978ddb2e0e71069976b1e5825d6cf457220422cae9; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
