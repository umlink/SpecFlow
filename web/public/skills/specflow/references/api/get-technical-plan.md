# 读取任务独立技术方案

- 方法与路径：`POST /api/developer/tasks/technical-plan/query`
- operationId：`developerTaskTechnicalPlan`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/tasks/technical-plan/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "taskId": "{{taskId}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量               | 固定取值来源与缺失处理                                                           |
| ------------------ | -------------------------------------------------------------------------------- |
| projectId / taskId | 本次已选本人任务；核对来源前后的查询使用相同对象，仅查询状态不要求额外查询一次。 |

## 调用前

读取任务后或读取业务资料前记录本次 contextHash，用于判定设计期间业务来源是否改变。

## 请求字段

| 字段      | 必填 | 类型          | 限制/默认  |
| --------- | ---- | ------------- | ---------- |
| projectId | 是   | string (uuid) | 见业务规则 |
| taskId    | 是   | string (uuid) | 见业务规则 |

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

返回 taskId/taskVersion/contextHash/bodyMd、status=missing/stale/ready、revision/updatedAt/updatedBy。ready 只证明业务指纹匹配，不证明仓库代码没变；核对当前代码及来源读取前后同一指纹、当前方案仍 ready 后，仍适用则直接复用，不保存或递增版本。仅 missing/stale 或确需修订时生成方案，设计后核对同一来源指纹才保存；来源核对不是无变化的保存/回读。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerTaskTechnicalPlan; sha256: b0151ebc8b24a7a30798cba5ab8e0d37dab006a3fb4798d24a38ef507ceb6125; source: server/openapi.json; checked: 2026-11-11 -->
