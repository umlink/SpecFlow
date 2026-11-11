# 确认后批量导入增量任务

- 方法与路径：`POST /api/developer/requirements/tasks`
- operationId：`developerCreateRequirementTasks`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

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

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "requirementId": "01900000-0000-7000-8000-000000000002",
  "sourceVersion": 7,
  "sources": [],
  "expectedTasks": [],
  "tasks": [
    {
      "title": "示例任务，提交前替换",
      "descriptionMd": "明确范围及验收",
      "priority": "P2",
      "estimateHours": null,
      "assignment": "unassigned"
    }
  ],
  "idempotencyKey": "replace-with-stable-uuid"
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段      | 结构                                                                                                                                                                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createdTasks` | array<object>；元素字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `replayed`     | boolean                                                                                                                                                                                                                                                        |

每批1～8项，expectedTasks≤1000，sources≤50，整份输入≤100 KiB；任务默认 todo、迭代继承需求、指派仅 me/unassigned，估算正数或null。data.createdTasks 是创建快照，replayed 标明重放；记录每个ID并 get-task 回读。多批前重读来源/全量集合并重新保存该批参数，不保证跨批原子性。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCreateRequirementTasks; sha256: b3a60a628714d9fefa6ed9f9391da0facf874639198de74638534d0fc4b10a38; source: server/openapi.json; checked: 2026-11-11 -->
