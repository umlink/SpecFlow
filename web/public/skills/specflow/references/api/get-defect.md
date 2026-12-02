# 读取缺陷上下文

- 方法与路径：`POST /api/developer/defects/context`
- operationId：`developerDefectContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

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

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                 | 固定取值来源与缺失处理                                                          |
| -------------------- | ------------------------------------------------------------------------------- |
| projectId / defectId | 已指定缺陷的真实作用域，或本人缺陷列表所选项的 projectId/id；不先要求另选项目。 |

## 调用前

明确缺陷时直接查详情。执行修复前核对 `readOnly=false`，当前负责人、状态及目标仓库也须符合本次修复范围。开发者 REST 的字段更新、状态和修复回写均要求当前负责人是本人。每次写入仍由服务端重验。

## 请求字段

| 字段      | 必填 | 类型          | 限制/默认  |
| --------- | ---- | ------------- | ---------- |
| projectId | 是   | string (uuid) | 见业务规则 |
| defectId  | 是   | string (uuid) | 见业务规则 |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段             | 结构                                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `id`                  | string (uuid)                                                                                       |
| `code`                | string                                                                                              |
| `projectId`           | string (uuid)                                                                                       |
| `title`               | string                                                                                              |
| `status`              | string                                                                                              |
| `readOnly`            | boolean。归档项目、其他人负责或未分配，以及待复测或已关闭时为 true。                                   |
| `resolution`          | string / null                                                                                       |
| `scene`               | string；`online`（线上）/ `offline`（线下）                                                         |
| `severity`            | string                                                                                              |
| `category`            | [缺陷类型](create-defect.md#缺陷类型) 或 `null`（未分类）                                           |
| `priority`            | string                                                                                              |
| `reporter`            | object；字段：id, displayName                                                                       |
| `assignee`            | object / null；字段：id, displayName                                                                |
| `requirement`         | object / null；字段：id, code, title                                                                |
| `requirementSnapshot` | object / null；字段：code, title                                                                    |
| `source`              | object / null；字段：testCaseId, caseCode, caseTitle                                                |
| `version`             | integer                                                                                             |
| `createdBy`           | object；字段：id, displayName                                                                       |
| `createdAt`           | string (date-time)                                                                                  |
| `updatedAt`           | string (date-time)                                                                                  |
| `documents`           | object                                                                                              |
| `descriptionMd`       | string / null                                                                                       |
| `resolutionReasonMd`  | string / null                                                                                       |
| `latestFix`           | object / null；字段：commitSha, branch, pullRequestUrl, ciRunUrl, summaryMd, clientName, reportedAt |
| `startedAt`           | string / null (date-time)                                                                           |
| `fixedAt`             | string / null (date-time)                                                                           |
| `closedAt`            | string / null (date-time)                                                                           |

问题描述集中在 descriptionMd。按 [四节说明](../markdown.md#缺陷问题描述) 识别步骤、实际、预期和环境。优先复用本次返回的需求、来源与修复证据。只在正文缺少决定性信息时补读对应来源。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerDefectContext; sha256: 94a419e934b6587a941624ddd039e9a42351af0bc853f50d3c5a0cccfcd5a697; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
