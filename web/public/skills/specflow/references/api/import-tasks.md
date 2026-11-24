# 确认后批量导入增量任务

- 方法与路径：`POST /api/developer/requirements/tasks`
- operationId：`developerCreateRequirementTasks`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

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
    "sources": "{{sources}}",
    "expectedTasks": "{{expectedTasks}}",
    "tasks": "{{tasks}}",
    "confirmCompletedRequirement": "{{confirmCompletedRequirement}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                        | 固定取值来源与缺失处理                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| sourceVersion               | 同一次完整 get-requirement 读取的 data.requirement.version；跨页保持一致。                  |
| sources                     | 已实际读取采用的 PRD 修订数组 [{resourceId,contentRevision}]，去重；明确未采用文件才为 []。 |
| expectedTasks               | 完整关联任务（含取消）的实际 [{id,version}] 数组，只有全量结果确实为空才为 []。             |
| tasks                       | 当前批次已确认的 1～8 项任务原生数组，嵌套字段用下方字段表；不能使用其他批次内容。          |
| confirmCompletedRequirement | 普通需求为 false；已完成需求仅在说明影响且用户明确同意后为 true。                           |

## 调用前

先 get-requirement 完整读取需求、采用 PRD 及所有关联任务（含取消），expectedTasks 精确包含各 id/version；只有真实空集合才传 []。sources 只记录已读 PRD 修订且不得重复。确认具体增量清单；取消需求拒绝，已完成需求需说明影响后明确同意才设 confirmCompletedRequirement=true。

## 请求字段

| 字段                        | 必填 | 类型          | 限制/默认                                           |
| --------------------------- | ---- | ------------- | --------------------------------------------------- |
| projectId                   | 是   | string (uuid) | 见业务规则                                          |
| requirementId               | 是   | string (uuid) | 见业务规则                                          |
| sourceVersion               | 是   | integer       | 最小 0                                              |
| sources                     | 否   | array<object> | 最多项 50                                           |
| sources[].resourceId        | 是   | string (uuid) | 见业务规则                                          |
| sources[].contentRevision   | 是   | integer       | 最小 0；不含最小值                                  |
| expectedTasks               | 是   | array<object> | 最多项 1000                                         |
| expectedTasks[].id          | 是   | string (uuid) | 见业务规则                                          |
| expectedTasks[].version     | 是   | integer       | 最小 0                                              |
| tasks                       | 是   | array<object> | 最少项 1；最多项 8                                  |
| tasks[].title               | 是   | string        | 最少字符 1；最多字符 200                            |
| tasks[].descriptionMd       | 否   | string / null | 默认 `null`                                         |
| tasks[].priority            | 否   | string        | 枚举 "P0", "P1", "P2", "P3"；默认 `"P2"`            |
| tasks[].estimateHours       | 否   | string / null | 正则 `^(0\|[1-9]\d{0,3})(\.\d{1,2})?$`；默认 `null` |
| tasks[].assignment          | 否   | string        | 枚举 "unassigned", "me"；默认 `"unassigned"`        |
| confirmCompletedRequirement | 否   | boolean       | 默认 `false`                                        |
| idempotencyKey              | 是   | string        | 正则 `^[\x21-\x7e]{1,64}$`                          |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段      | 结构                                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createdTasks` | array<object>；元素字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `replayed`     | boolean                                                                                                                                                                                                                                                        |

每批1～8项，expectedTasks≤1000，sources≤50，整份输入≤100 KiB；任务默认 todo、迭代继承需求、指派仅 me/unassigned，估算正数或null。data.createdTasks 是创建快照，replayed 标明重放；记录每个ID并 get-task 回读。多批前重读来源/全量集合并重新保存该批参数，不保证跨批原子性。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCreateRequirementTasks; sha256: 0470d7c1646d172e3b2374717e3a46863354a303bbdeff9a51609456998a29b8; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
