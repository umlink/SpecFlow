# 读取需求、PRD 和关联任务

- 方法与路径：`POST /api/developer/requirements/context`
- operationId：`developerRequirementContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

resourceId 与 contentRevision 必须同时提供或同时省略；includeRelatedTasks=false 时不能再传 taskLimit/taskCursor。PRD 正文需明确选择真实文件修订。

## 请求字段

| 字段                | 必填 | 类型          | 限制/默认          |
| ------------------- | ---- | ------------- | ------------------ |
| projectId           | 是   | string (uuid) | 见业务规则         |
| requirementId       | 是   | string (uuid) | 见业务规则         |
| resourceId          | 否   | string (uuid) | 见业务规则         |
| contentRevision     | 否   | integer       | 最小 0；不含最小值 |
| taskLimit           | 否   | integer       | 最小 1；最大 100   |
| taskCursor          | 否   | string        | 最多字符 2048      |
| includeRelatedTasks | 否   | boolean       | 见业务规则         |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "requirementId": "01900000-0000-7000-8000-000000000002",
  "taskLimit": 100
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段              | 结构                                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requirement`          | object；字段：id, code, projectId, title, priority, assignee, iterationId, hasCloseSnapshot, version, createdBy, createdAt, updatedAt, labels, status, documents, descriptionMd, acceptanceCriteriaMd |
| `iteration`            | object / null；字段：id, code, name, goalMd, status, version                                                                                                                                          |
| `prds`                 | object；字段：treeVersion, items, document                                                                                                                                                            |
| `tasks`                | object / null；字段：items, total, pageInfo                                                                                                                                                           |
| `relatedTasksIncluded` | boolean                                                                                                                                                                                               |
| `prototypes`           | object；字段：items                                                                                                                                                                                   |
| `otherAttachmentsRead` | boolean                                                                                                                                                                                               |
| `readOnly`             | boolean                                                                                                                                                                                               |

data.requirement 包含正文/验收/版本；prds.items 只是目录，prds.document 才是本次读取的 PRD 正文；prototypes 也是目录，otherAttachmentsRead=false。规划按 tasks.pageInfo 续传 taskCursor，比较每页 requirement.version，完整读取所有关联任务包含取消项；只读正文时 includeRelatedTasks=false。挂载资料用 prds.treeVersion。

消费路径：`prds.items[]` 的 `id`、`category`、`nodeType`、`contentRevision` 用于选文件；只有 `prds.document.markdown` 才是实际读取的正文，同时保留其 `resourceId/contentRevision/sha256`。`tasks.items[]` 的 `id/version/status` 用于覆盖与导入比较，`tasks.pageInfo.nextCursor` 用于续页，不使用外层列表的游标字段。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerRequirementContext; sha256: 605b4fa13da5229c3cabac9be7ed7b9a43e82a3ff2eb2535fb0d5b3095c7c808; source: server/openapi.json; checked: 2026-11-11 -->
