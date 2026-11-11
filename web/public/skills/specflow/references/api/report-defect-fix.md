# 报告缺陷修复与检查证据

- 方法与路径：`POST /api/developer/defects/fix`
- operationId：`developerDefectFix`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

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

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "defectId": "01900000-0000-7000-8000-000000000004",
  "version": 7,
  "result": "not_fixed",
  "summaryMd": "示例：检查未全部完成，保留处理中",
  "checks": [
    {
      "name": "回归检查",
      "status": "skipped",
      "details": "未执行"
    }
  ],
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

fix_available 进入 ready_for_retest 并记录客户端自报，not_fixed 保持处理状态；缺陷检查枚举 passed/failed/skipped/unknown。summaryMd 必填，检查最多20项，证据 URL 仅真实无凭据 HTTP(S)。返回为原提交快照，始终再 get-defect，等待网页人工复测。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerDefectFix; sha256: 7170f7ace351f931bbe7360f0ce71fa9a14ad24674a48fe1c05b68dc41d52167; source: server/openapi.json; checked: 2026-11-11 -->
