# 读取需求、PRD 和关联任务

- 方法与路径：`POST /api/developer/requirements/context`
- operationId：`developerRequirementContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按[模板规则](../request-building.md#模板填值规则)填入原生值，只发送业务参数。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements/context",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "requirementId": "{{requirementId}}",
    "resourceId": "{{resourceId}}",
    "contentRevision": "{{contentRevision}}",
    "taskLimit": "{{taskLimit}}",
    "taskCursor": "{{taskCursor}}",
    "includeRelatedTasks": "{{includeRelatedTasks}}"
  }
}
```

通用变量见[固定来源](../request-building.md#常用值的固定来源)。本接口另需：

| 变量                         | 固定取值来源与缺失处理                                                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| resourceId / contentRevision | 所选真实文件节点的 id/contentRevision，成对替换；不读文件时成对删除。                                                         |
| includeRelatedTasks          | 任务规划、导入核对或需求交付审查取原生 true；创建回读、挂载、普通正文读取取 false。                                                          |
| taskLimit / taskCursor       | includeRelatedTasks=true 时 taskLimit=100，首页删除 taskCursor，续页取 data.tasks.pageInfo.nextCursor；false 时两字段都删除。 |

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

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段              | 结构                                                                                                                                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requirement`          | object；字段：id, code, projectId, title, priority, assignee, iterationId, version, createdBy, createdAt, updatedAt, status, documents, descriptionMd, acceptanceCriteriaMd |
| `iteration`            | object / null；字段：id, code, name, goalMd, status, version                                                                                                                                          |
| `prds`                 | object；字段：treeVersion, items, document                                                                                                                                                            |
| `tasks`                | object / null；字段：items, total, pageInfo                                                                                                                                                           |
| `relatedTasksIncluded` | boolean                                                                                                                                                                                               |
| `prototypes`           | object；字段：items                                                                                                                                                                                   |
| `otherAttachmentsRead` | boolean                                                                                                                                                                                               |
| `readOnly`             | boolean                                                                                                                                                                                               |

data.requirement 包含正文/验收/版本；prds.items 只是目录，prds.document 才是本次读取的 PRD 正文；prototypes 也是目录，otherAttachmentsRead=false。规划按 tasks.pageInfo 续传 taskCursor，比较每页 requirement.version 与 prds.treeVersion，完整读取所有关联任务包含取消项；创建回读、更新字段及资料核对时 includeRelatedTasks=false。挂载/替换资料共用 prds.treeVersion；字段更新用 requirement.version，原节点替换用其 node.version，不混用 contentRevision。readOnly=true 表示本上下文请求只读，不用于推导对象写权限或归档状态。

资料节点提供 `updatedBy`（更新人 id/displayName，无法找到时为 null）和 `updatedAt`（更新时间）；PRD 与交互稿采用相同字段。

消费路径：`prds.items[]` 的 `id`、`category`、`nodeType`、`contentRevision` 用于选文件；只有 `prds.document.markdown` 才是实际读取的正文，同时保留其 `resourceId/contentRevision/sha256`。`tasks.items[]` 的 `id/version/status` 用于覆盖与导入比较，任务摘要可提供 `requirement.code/title` 和 `assignee.avatarUrl`；`tasks.pageInfo.nextCursor` 用于续页，不使用外层列表的游标字段。

读取已选 PRD 正文返回 413 时，按 [同修订原稿下载](download-resource.md) 补读正文；目录、任务等其他所需上下文仍须分别核实。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

ZIP 交互稿节点的 prototypeBundle 提供 entries（HTML 路径）及 defaultEntry（默认入口/null）。目录只表示文件存在，不表示已读取入口或依赖；按需读取指定入口静态语义或下载原包。

<!-- contract-operation: developerRequirementContext; sha256: c0cb1c0ee6c48807cb4ba8af3e5abc4a1d33699a30708771859b32267b63946c; source: server/openapi.json; checked: 2026-12-07 -->

requirement.clarifications 返回问题、来源、提出人及时间、决议、确认人及时间和确认时的 PRD 版本；decision 为空即待明确。recentChanges 为最新 20 条变更，按修订倒序。
