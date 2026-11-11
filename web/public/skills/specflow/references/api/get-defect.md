# 读取缺陷上下文

- 方法与路径：`POST /api/developer/defects/context`
- operationId：`developerDefectContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

明确缺陷时直接查详情；自动修复先核对当前仍分配给本人和目标仓库匹配。服务端本人写入关系也允许报告人，但不能借此扩张自动执行范围。

## 请求字段

| 字段      | 必填 | 类型          | 限制/默认  |
| --------- | ---- | ------------- | ---------- |
| projectId | 是   | string (uuid) | 见业务规则 |
| defectId  | 是   | string (uuid) | 见业务规则 |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "defectId": "01900000-0000-7000-8000-000000000004"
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

返回正文、复现/预期/实际/环境、关联需求任务、测试来源和 latestFix、版本。需要时再读关联对象/评论；缺失复现环境不能声称已复现。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerDefectContext; sha256: 53ec086d061927a2b62fd2413c2e5ddbbafdbde41bbb473a72de8763a911d225; source: server/openapi.json; checked: 2026-11-11 -->
