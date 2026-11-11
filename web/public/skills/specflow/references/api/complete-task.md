# 确认后完成本人任务

- 方法与路径：`POST /api/developer/tasks/complete`
- operationId：`developerCompleteMyTask`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

先读当前任务、关联需求和采用 PRD。仅当前负责人、执行态与有效项目可写；expectedVersion/requirementVersion/sources 规则同 update-task-state。展示具体交付、检查与未验证项取得确认；检查通过不自动授权完成，失败/未运行由用户判断是否满足边界。

## 请求字段

| 字段                      | 必填 | 类型                | 限制/默认                              |
| ------------------------- | ---- | ------------------- | -------------------------------------- |
| projectId                 | 是   | string (uuid)       | 见业务规则                             |
| taskId                    | 是   | string (uuid)       | 见业务规则                             |
| expectedVersion           | 是   | integer             | 最小 0                                 |
| requirementVersion        | 否   | integer / null      | 最小 0；默认 `null`                    |
| sources                   | 否   | array<object>       | 最多项 100                             |
| sources[].resourceId      | 是   | string (uuid)       | 见业务规则                             |
| sources[].contentRevision | 是   | integer             | 最小 0；不含最小值                     |
| idempotencyKey            | 是   | string              | 正则 `^[\x21-\x7e]{1,64}$`             |
| summary                   | 是   | string              | 最少字符 1；最多字符 4000              |
| checks                    | 否   | array<object>       | 最多项 20；默认 `[]`                   |
| checks[].name             | 是   | string              | 最少字符 1；最多字符 200               |
| checks[].command          | 否   | string / null       | 最少字符 1；最多字符 1000；默认 `null` |
| checks[].status           | 是   | string              | 枚举 "passed", "failed", "not_run"     |
| checks[].result           | 是   | string              | 最少字符 1；最多字符 1000              |
| unverified                | 否   | array<string>       | 最多项 20；默认 `[]`                   |
| links                     | 否   | array<string (uri)> | 最多项 5；默认 `[]`                    |
| clientName                | 否   | string              | 最少字符 1；最多字符 100               |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "taskId": "01900000-0000-7000-8000-000000000003",
  "expectedVersion": 7,
  "requirementVersion": null,
  "sources": [],
  "summary": "示例交付摘要，提交前替换",
  "checks": [
    {
      "name": "类型检查",
      "status": "not_run",
      "result": "未执行，不能视为通过"
    }
  ],
  "unverified": ["示例：真实环境未验收"],
  "links": [],
  "clientName": "SpecFlow",
  "idempotencyKey": "replace-with-stable-uuid"
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段        | 结构                                                                                                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`           | object；字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, parentTaskId, labels, status, requirementId, estimateHours, dueDate, documents, descriptionMd, blockedReason |
| `commentId`      | string / null (uuid)                                                                                                                                                                                                                                |
| `appliedVersion` | integer                                                                                                                                                                                                                                             |
| `replayed`       | boolean                                                                                                                                                                                                                                             |

原子提交 done 和“编码助手完成记录”评论；summary/检查/未验证项按字面文本转义，不承载 Mermaid。checks 枚举 passed/failed/not_run，与缺陷不同。返回 task/commentId/appliedVersion/replayed；记录后回读 get-task，原操作成功与当前状态分别报告。不完成需求或迭代，不隐含提交代码/部署/工时。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCompleteMyTask; sha256: 511c00a2716003e42fe0364b4150ffa07e753f17bf02cc5130281fbf708fdaf2; source: server/openapi.json; checked: 2026-11-11 -->
