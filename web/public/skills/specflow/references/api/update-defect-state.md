# 更新本人缺陷处理状态

- 方法与路径：`POST /api/developer/defects/state`
- operationId：`developerDefectState`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

仅报告人或负责人且有项目写资格，自动执行仍按当前负责人授权。to 仅 in_progress 或 waiting_design；待设计必须 resolution=design_change_required 且 reasonMd 非空。不能重开或关闭。

## 请求字段

| 字段           | 必填 | 类型          | 限制/默认                            |
| -------------- | ---- | ------------- | ------------------------------------ |
| version        | 是   | integer       | 最小 0                               |
| to             | 是   | string        | 枚举 "in_progress", "waiting_design" |
| resolution     | 否   | string / null | 枚举 "design_change_required", null  |
| reasonMd       | 否   | string / null | 见业务规则                           |
| projectId      | 是   | string (uuid) | 见业务规则                           |
| defectId       | 是   | string (uuid) | 见业务规则                           |
| idempotencyKey | 是   | string        | 最少字符 1；最多字符 64              |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "defectId": "01900000-0000-7000-8000-000000000004",
  "version": 7,
  "to": "in_progress",
  "idempotencyKey": "replace-with-stable-uuid"
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段             | 结构                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `id`                  | string (uuid)                                                                                       |
| `code`                | string                                                                                              |
| `projectId`           | string (uuid)                                                                                       |
| `title`               | string                                                                                              |
| `status`              | string                                                                                              |
| `resolution`          | string / null                                                                                       |
| `severity`            | string                                                                                              |
| `priority`            | string                                                                                              |
| `reporter`            | object；字段：id, displayName                                                                       |
| `assignee`            | object / null；字段：id, displayName                                                                |
| `requirement`         | object / null；字段：id, code, title                                                                |
| `iteration`           | object / null；字段：id, code, name                                                                 |
| `requirementSnapshot` | object / null；字段：code, title                                                                    |
| `iterationSnapshot`   | object / null；字段：code, name                                                                     |
| `source`              | object / null；字段：testRunId, testRunItemId, testCaseId, caseCode, caseTitle, failedStepId        |
| `relatedTaskId`       | string / null (uuid)                                                                                |
| `version`             | integer                                                                                             |
| `createdBy`           | object；字段：id, displayName                                                                       |
| `createdAt`           | string (date-time)                                                                                  |
| `updatedAt`           | string (date-time)                                                                                  |
| `documents`           | object                                                                                              |
| `descriptionMd`       | string / null                                                                                       |
| `expectedMd`          | string / null                                                                                       |
| `actualMd`            | string / null                                                                                       |
| `reproStepsMd`        | string / null                                                                                       |
| `environmentMd`       | string / null                                                                                       |
| `resolutionReasonMd`  | string / null                                                                                       |
| `sourceObservedMd`    | string / null                                                                                       |
| `sourceEvidence`      | object / null；字段：refs, notesMd                                                                  |
| `latestFix`           | object / null；字段：commitSha, branch, pullRequestUrl, ciRunUrl, summaryMd, clientName, reportedAt |
| `startedAt`           | string / null (date-time)                                                                           |
| `fixedAt`             | string / null (date-time)                                                                           |
| `closedAt`            | string / null (date-time)                                                                           |

返回提交时缺陷快照，再 get-defect 读当前状态。reported/reopened 明确开始后置 in_progress；已 in_progress 不重复写入。采用幂等恢复返回旧快照不能覆盖人工后续关闭/重开。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerDefectState; sha256: 5b2e3af7d524217de1f708646f3bd60b72b986c41b84ea959505b2a84cb5e5fa; source: server/openapi.json; checked: 2026-11-11 -->
