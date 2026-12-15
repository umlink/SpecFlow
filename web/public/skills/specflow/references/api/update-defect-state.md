# 更新本人缺陷处理状态

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/defects/state",
  "auth": "developer",
  "format": "json",
  "body": {
    "version": "{{defectVersion}}",
    "to": "{{to}}",
    "resolution": "{{resolution}}",
    "reasonMd": "{{reasonMd}}",
    "projectId": "{{projectId}}",
    "defectId": "{{defectId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

参数来源

- `defectVersion` 最新 get-defect 的 data.version。
- `to` 本次明确开始为 in_progress；已有明确产品决定需要等待设计时才为 waiting_design。
- `resolution / reasonMd` waiting_design 时必须 design_change_required，原因可选；其他分支未提供时删除。

## 调用前

仅当前负责人为本人且有实时项目写资格时允许；仅为报告人或管理者不能绕过。to 仅 in_progress 或 waiting_design；待设计必须 resolution=design_change_required，reasonMd 可选。不能重开或关闭。网页复制指令明确要求修复时已授权开始处理，未决业务语义仍须先澄清。

## 请求字段

- `version` 必填 integer，最小 0
- `to` 必填 string，枚举 "in_progress", "waiting_design"
- `resolution` 可选 string / null，枚举 "design_change_required", null
- `reasonMd` 可选 string / null
- `projectId` 必填 string (uuid)
- `defectId` 必填 string (uuid)
- `idempotencyKey` 必填 string，最少字符 1；最多字符 64

## 成功数据与后续操作

`data` 字段

- `id` string (uuid)
- `code` string
- `projectId` string (uuid)
- `title` string
- `status` string
- `resolution` string / null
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

返回提交时缺陷快照，再 get-defect 读当前状态。reported/reopened 明确开始后置 in_progress；已 in_progress 不重复写入。采用幂等恢复返回旧快照不能覆盖人工后续关闭/重开。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
