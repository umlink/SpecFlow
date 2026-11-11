# 读取任务独立技术方案

- 方法与路径：`POST /api/developer/tasks/technical-plan/query`
- operationId：`developerTaskTechnicalPlan`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

读取任务后或读取业务资料前记录本次 contextHash，用于判定设计期间业务来源是否改变。

## 请求字段

| 字段      | 必填 | 类型          | 限制/默认  |
| --------- | ---- | ------------- | ---------- |
| projectId | 是   | string (uuid) | 见业务规则 |
| taskId    | 是   | string (uuid) | 见业务规则 |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "taskId": "01900000-0000-7000-8000-000000000003"
}
```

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

返回 taskId/taskVersion/contextHash/bodyMd、status=missing/stale/ready、revision/updatedAt/updatedBy。ready 只证明业务指纹匹配，不证明仓库代码没变；生成后再次查询核对同指纹，然后 save-technical-plan。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerTaskTechnicalPlan; sha256: b0151ebc8b24a7a30798cba5ab8e0d37dab006a3fb4798d24a38ef507ceb6125; source: server/openapi.json; checked: 2026-11-11 -->
