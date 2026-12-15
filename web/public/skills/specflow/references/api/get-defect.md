# 读取缺陷上下文

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/defects/context",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "defectId": "{{defectId}}"
  }
}
```

参数来源

- `projectId / defectId` 已指定缺陷的真实作用域，或本人缺陷列表所选项的 projectId/id；不先要求另选项目。

## 调用前

明确缺陷时直接查详情。执行修复前核对 `readOnly=false`，当前负责人、状态及目标仓库也须符合本次修复范围。开发者 REST 的字段更新、状态和修复回写均要求当前负责人是本人。每次写入仍由服务端重验。

## 请求字段

- `projectId` 必填 string (uuid)
- `defectId` 必填 string (uuid)

## 成功数据与后续操作

`data` 字段

- `id` string (uuid)
- `code` string
- `projectId` string (uuid)
- `title` string
- `status` string
- `readOnly` boolean。归档项目、其他人负责或未分配，以及待复测或已关闭时为 true。
- `resolution` string / null
- `scene` string；`online`（线上）/ `offline`（线下）
- `severity` string
- `category` [缺陷类型](create-defect.md#缺陷类型) 或 `null`（未分类）
- `priority` string
- `reporter` object；字段：id, displayName
- `assignee` object / null；字段：id, displayName
- `requirement` object / null；字段：id, code, title
- `requirementSnapshot` object / null；字段：code, title
- `source` object / null；字段：testCaseId, caseCode, caseTitle
- `version` integer
- `createdBy` object；字段：id, displayName
- `createdAt` string (date-time)
- `updatedAt` string (date-time)
- `documents` object
- `descriptionMd` string / null
- `resolutionReasonMd` string / null
- `latestFix` object / null；字段：commitSha, branch, pullRequestUrl, ciRunUrl, summaryMd, clientName, reportedAt
- `startedAt` string / null (date-time)
- `fixedAt` string / null (date-time)
- `closedAt` string / null (date-time)

问题描述集中在 descriptionMd。按 [四节说明](../markdown.md#缺陷问题描述) 识别步骤、实际、预期和环境。优先复用本次返回的需求、来源与修复证据。只在正文缺少决定性信息时补读对应来源。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
