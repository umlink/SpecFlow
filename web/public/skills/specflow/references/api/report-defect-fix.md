# 报告缺陷修复与检查证据

幂等业务写入。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/defects/fix",
  "auth": "developer",
  "format": "json",
  "body": {
    "version": "{{defectVersion}}",
    "result": "{{result}}",
    "summaryMd": "{{summaryMd}}",
    "commitSha": "{{commitSha}}",
    "branch": "{{branch}}",
    "pullRequestUrl": "{{pullRequestUrl}}",
    "ciRunUrl": "{{ciRunUrl}}",
    "clientName": "{{clientName}}",
    "checks": "{{checks}}",
    "projectId": "{{projectId}}",
    "defectId": "{{defectId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

参数来源

- `defectVersion` 最新 get-defect 的 data.version，不取 task.version。
- `result` 有实际检查且 checks 非空、全部 passed 才为 fix_available，否则 not_fixed；基于已确认交付而非默认猜测。
- `summaryMd / checks` 用户已确认的真实修复摘要及本接口 passed/failed/skipped/unknown 检查数组；真实无检查可用 []，但不能报告 fix_available。
- `commitSha / branch / pullRequestUrl / ciRunUrl / clientName` 仅本次已有的真实交付元信息；未提供则删除字段，不为填它们扫描 Git/CI 或提交代码。

## 调用前

先展示改动、真实检查和未验证项，经确认才回写。fix_available 仅实际执行且 checks 非空、全部 passed；否则 not_fixed。允许处理状态由当前缺陷校验，不能跳过处理过程；禁止 closed。

## 请求字段

- `version` 必填 integer，最小 0
- `result` 必填 string，枚举 "fix_available", "not_fixed"
- `summaryMd` 必填 string，最少字符 1；最多字符 10000
- `commitSha` 可选 string / null，最多字符 200
- `branch` 可选 string / null，最多字符 200
- `pullRequestUrl` 可选 string / null (uri)，最多字符 1000
- `ciRunUrl` 可选 string / null (uri)，最多字符 1000
- `clientName` 可选 string / null，最多字符 100
- `checks` 可选 `array<object>`，最多项 20；默认 `[]`
- `checks[].name` 必填 string，最少字符 1；最多字符 120
- `checks[].status` 必填 string，枚举 "passed", "failed", "skipped", "unknown"
- `checks[].details` 可选 string / null，最多字符 500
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

fix_available 进入 ready_for_retest 并记录客户端自报，not_fixed 保持处理状态，但同样递增版本并记录本次回报；缺陷检查枚举 passed/failed/skipped/unknown。summaryMd 必填，检查最多20项，证据 URL 仅真实无凭据 HTTP(S)。返回为原提交快照，始终再 get-defect，等待网页人工复测。

## 失败与恢复

按[写入恢复](../protocol.md#写入记录与恢复)处理。成功核对当前对象，冲突保留草稿并重读。
