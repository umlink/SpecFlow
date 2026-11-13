# 创建草案需求

- 方法与路径：`POST /api/developer/requirements`
- operationId：`developerCreateRequirement`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/requirements",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "title": "{{title}}",
    "descriptionMd": "{{descriptionMd}}",
    "acceptanceCriteriaMd": "{{acceptanceCriteriaMd}}",
    "priority": "{{priority}}",
    "iterationId": "{{iterationId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                             | 固定取值来源与缺失处理                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| title / priority / descriptionMd | 向导已确认的名称、显式优先级、非空需求概述；必填流程缺失即等待输入，不采用示例值或 P2 猜测。 |
| acceptanceCriteriaMd             | 用户输入或其确认的 AI 生成验收；不能把尚未分析当作已跳过。                                   |
| iterationId                      | 本次已选择迭代的真实 ID；用户明确跳过时替换为 JSON null，不是字符串。                        |

## 调用前

按 `specflow-prd` 顺序收集并确认需求字段后立即创建；不等待 PRD 或 HTML 生成。描述/验收各不超过 100 KiB，状态由服务端创建为草案，负责人由服务端指定为当前登录用户。请求不接受 assigneeId/status/documents/attachments。Skill 要求显式选择优先级，即使接口有 P2 默认值也不能替用户跳过。迭代可为 null，需要选择时先读 [可选迭代](list-iterations.md)。

## 版本说明模板

需求概述首部预置以下四列表格，服务端对缺少约定顶部表格的新建正文提供兜底，并保留用户正文：

| 时间             | 版本号 | 变更人       | 变更内容说明 |
| ---------------- | ------ | ------------ | ------------ |
| 组织时区当前时间 | v1.0   | 当前认证用户 | 初始版本     |

表内首行使用真实当前用户及服务端时间；Skill 不从 Git 作者或其他本地身份推断变更人。已有表格按用户确认内容保留，创建成功后回读实际描述；后续变更由用户人工维护，不强制补填或自动升版。接口仍使用现有 descriptionMd，不新增未定义字段。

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

返回新需求 id/code/version。先记录 ID，再 get-requirement 回读正文、assignee.id 与实际迭代；应核对 assignee.id 与当前登录 userId 一致，部署差异须说明，不能声称未分配即本人负责。之后自动生成 PRD 初稿，确认后再分别上传/挂载资料。超时未知只能按通用协议同身份同参同键恢复；不要因列表没看到就换键创建。创建不完成需求，也不创建任务。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerCreateRequirement; sha256: 600e3a2a806a8d70aac1bb8dce787c3dc5034c8ba16561e3293ce3528ed402c5; source: server/openapi.json; checked: 2026-11-11 -->
