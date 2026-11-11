# 报告缺陷修复与检查证据

- 方法与路径：`POST /api/developer/defects/fix`
- operationId：`developerDefectFix`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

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

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                                                        | 固定取值来源与缺失处理                                                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| defectVersion                                               | 最新 get-defect 的 data.version，不取 task.version。                                                                   |
| result                                                      | 有实际检查且 checks 非空、全部 passed 才为 fix_available，否则 not_fixed；基于已确认交付而非默认猜测。                 |
| summaryMd / checks                                          | 用户已确认的真实修复摘要及本接口 passed/failed/skipped/unknown 检查数组；真实无检查可用 []，但不能报告 fix_available。 |
| commitSha / branch / pullRequestUrl / ciRunUrl / clientName | 仅本次已有的真实交付元信息；未提供则删除字段，不为填它们扫描 Git/CI 或提交代码。                                       |

## 调用前

先展示改动、真实检查和未验证项，经确认才回写。fix_available 仅实际执行且 checks 非空、全部 passed；否则 not_fixed。允许处理状态由当前缺陷校验，不能跳过处理过程；禁止 closed。

## 请求字段

| 字段             | 必填 | 类型                | 限制/默认                                     |
| ---------------- | ---- | ------------------- | --------------------------------------------- |
| version          | 是   | integer             | 最小 0                                        |
| result           | 是   | string              | 枚举 "fix_available", "not_fixed"             |
| summaryMd        | 是   | string              | 最少字符 1；最多字符 10000                    |
| commitSha        | 否   | string / null       | 最多字符 200                                  |
| branch           | 否   | string / null       | 最多字符 200                                  |
| pullRequestUrl   | 否   | string / null (uri) | 最多字符 1000                                 |
| ciRunUrl         | 否   | string / null (uri) | 最多字符 1000                                 |
| clientName       | 否   | string / null       | 最多字符 100                                  |
| checks           | 否   | array<object>       | 最多项 20；默认 `[]`                          |
| checks[].name    | 是   | string              | 最少字符 1；最多字符 120                      |
| checks[].status  | 是   | string              | 枚举 "passed", "failed", "skipped", "unknown" |
| checks[].details | 否   | string / null       | 最多字符 500                                  |
| projectId        | 是   | string (uuid)       | 见业务规则                                    |
| defectId         | 是   | string (uuid)       | 见业务规则                                    |
| idempotencyKey   | 是   | string              | 最少字符 1；最多字符 64                       |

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

fix_available 进入 ready_for_retest 并记录客户端自报，not_fixed 保持处理状态；缺陷检查枚举 passed/failed/skipped/unknown。summaryMd 必填，检查最多20项，证据 URL 仅真实无凭据 HTTP(S)。返回为原提交快照，始终再 get-defect，等待网页人工复测。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerDefectFix; sha256: 7170f7ace351f931bbe7360f0ce71fa9a14ad24674a48fe1c05b68dc41d52167; source: server/openapi.json; checked: 2026-11-11 -->
