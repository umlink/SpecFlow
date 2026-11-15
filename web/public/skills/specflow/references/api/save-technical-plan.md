# 保存本人任务技术方案

- 方法与路径：`POST /api/developer/tasks/technical-plan`
- operationId：`developerSaveTaskTechnicalPlan`
- 性质：幂等业务写入；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/technical-plan",
  "auth": "developer",
  "format": "json",
  "body": {
    "version": "{{planTaskVersion}}",
    "contextHash": "{{contextHash}}",
    "bodyMd": "{{bodyMd}}",
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}",
    "idempotencyKey": "{{idempotencyKey}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量                          | 固定取值来源与缺失处理                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| planTaskVersion / contextHash | 最新 get-technical-plan 返回 data.taskVersion / data.contextHash，且来源读取前后指纹一致；version 是原生整数，不用示例 0。 |
| bodyMd                        | 该任务已生成的完整非空 Markdown 方案，不是摘要或文件路径；保留实际换行。                                                   |

## 调用前

version 取方案查询的 taskVersion；contextHash 必须来自读取来源前后均一致的当前值，示例零串不得提交。当前负责人且任务非终态；每任务一份 bodyMd≤100 KiB、非空，无内部附件引用。用户已授权执行任务时必要的方案保存不增加审批；已有 ready 方案经代码核对仍适用时不调用本接口，避免无变化地递增版本/修订。

## 请求字段

| 字段           | 必填 | 类型          | 限制/默认                  |
| -------------- | ---- | ------------- | -------------------------- |
| version        | 是   | integer       | 最小 0                     |
| contextHash    | 是   | string        | 正则 `^[a-f0-9]{64}$`      |
| bodyMd         | 是   | string        | 见业务规则                 |
| projectId      | 是   | string (uuid) | 见业务规则                 |
| taskId         | 是   | string (uuid) | 见业务规则                 |
| idempotencyKey | 是   | string        | 正则 `^[\x21-\x7e]{1,64}$` |

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段     | 结构          |
| ------------- | ------------- |
| `status`      | string        |
| `revision`    | integer       |
| `updatedAt`   | string / null |
| `updatedBy`   | string / null |
| `taskId`      | string (uuid) |
| `taskVersion` | integer       |
| `contextHash` | string        |
| `bodyMd`      | string / null |

保存递增任务版本及方案修订；回读 get-technical-plan 确认 ready/实际正文，再 get-task 读取最新版本开始。来源冲突保留草稿并重新设计，不只刷新指纹或版本覆盖；未知结果用原键/原参恢复，不能用新版本重发原未知请求。

## 失败与恢复

写入前保存完整原参数、键、身份和授权内容。有效七天窗口内仅按通用协议最多一次同身份/同参/同键恢复；版本或来源冲突保留草稿并重读，修改参数需形成明确的新操作。结果未知时不能换键或仅更新版本重发；返回原快照后再回读当前对象。

<!-- contract-operation: developerSaveTaskTechnicalPlan; sha256: cf28d8e2c23e4146c7718300fca3a0d63c27cdd90a2da229e038236055fac5c8; source: server/openapi.json; checked: 2026-11-11 -->
