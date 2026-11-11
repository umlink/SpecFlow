# 创建草案需求

- 方法与路径：`POST /api/developer/requirements`
- operationId：`developerCreateRequirement`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

author 已完成澄清，展示需求字段和拟创建资料取得具体确认；描述/验收各不超过 100 KiB，状态由服务端创建为草案。不得额外提交 status/documents/attachments。

## 请求字段

| 字段                 | 必填 | 类型                 | 限制/默认                                |
| -------------------- | ---- | -------------------- | ---------------------------------------- |
| projectId            | 是   | string (uuid)        | 见业务规则                               |
| title                | 是   | string               | 最少字符 1；最多字符 200                 |
| descriptionMd        | 否   | string / null        | 见业务规则                               |
| acceptanceCriteriaMd | 否   | string / null        | 见业务规则                               |
| priority             | 否   | string               | 枚举 "P0", "P1", "P2", "P3"；默认 `"P2"` |
| iterationId          | 否   | string / null (uuid) | 见业务规则                               |
| idempotencyKey       | 是   | string               | 正则 `^[\x21-\x7e]{1,64}$`               |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "title": "示例需求，提交前替换为已确认内容",
  "descriptionMd": "业务目标",
  "acceptanceCriteriaMd": "可观察验收",
  "priority": "P2",
  "idempotencyKey": "replace-with-stable-uuid"
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段              | 结构                                     |
| ---------------------- | ---------------------------------------- |
| `id`                   | string (uuid)                            |
| `code`                 | string                                   |
| `projectId`            | string (uuid)                            |
| `title`                | string                                   |
| `priority`             | string                                   |
| `assignee`             | object / null；字段：id, displayName     |
| `iterationId`          | string / null (uuid)                     |
| `hasCloseSnapshot`     | boolean                                  |
| `version`              | integer                                  |
| `createdBy`            | object；字段：id, displayName            |
| `createdAt`            | string                                   |
| `updatedAt`            | string                                   |
| `labels`               | array<object>；元素字段：id, name, color |
| `status`               | string                                   |
| `documents`            | object                                   |
| `descriptionMd`        | string / null                            |
| `acceptanceCriteriaMd` | string / null                            |

返回新需求 id/code/version。先记录 ID，再 get-requirement 回读，之后才分别上传/挂载资料。超时未知只能按通用协议同身份同参同键恢复；不要因列表没看到就换键创建。创建不完成需求，也不创建任务。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCreateRequirement; sha256: d76a834dcb3337149d4ded91321b91027c2eb06404f2d3df1f79cd496884c134; source: server/openapi.json; checked: 2026-11-11 -->
