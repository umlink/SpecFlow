# 查询当前项目可选迭代

- 方法与路径：`POST /api/developer/iterations/query`
- operationId：`developerAvailableIterations`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：开发者 accessToken，实时校验当前组织及项目成员资格。公共规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/iterations/query",
  "auth": "developer",
  "format": "json",
  "body": {
    "projectId": "{{projectId}}",
    "limit": 20,
    "cursor": "{{cursor}}"
  }
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量               | 固定取值来源与缺失处理                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------- |
| projectId / cursor | 只在用户要选迭代时查询；跳过不发请求。首页省略 cursor，加载更多按同项目及同 limit 续页。 |

## 调用前

`specflow-prd` 已确认项目，用户希望选择迭代时才调用；明确跳过则不查询并传 `iterationId=null`。返回待开始、开发中、测试中和待发布迭代；已发布不可选择；本接口不是初始化/登录的步骤。

## 请求字段

| 字段      | 必填 | 类型          | 限制/默认                              |
| --------- | ---- | ------------- | -------------------------------------- |
| projectId | 是   | string (uuid) | 当前用户可读的项目                     |
| limit     | 否   | integer       | 1～50，默认 20                         |
| cursor    | 否   | string        | 最多 2048 字符，仅使用同查询上页返回值 |

组织来自 Token，不传 tenantId/status；游标绑定身份、项目和页大小，不自造或跨条件复用。

## 成功数据与后续

验证 HTTP 与业务外壳成功后读取 `data`：

| 字段     | 结构                                                                   |
| -------- | ---------------------------------------------------------------------- |
| items    | 数组；每项 id/code/name/status/version/plannedStartDate/plannedEndDate |
| total    | 当前项目未完成迭代总数，非当前页数                                     |
| pageInfo | hasMore 与 nextCursor                                                  |
| readOnly | 项目是否因归档而业务只读                                               |

名称、编码、状态和计划日期足够供用户选择，不读取迭代完整内容、工时或任务。按 `hasMore/nextCursor` 续页，允许用户选择已展示项或加载更多，不能宣称首页为全部候选。无候选可跳过；`readOnly=true` 时停止需求创建。项目授权不因拿到游标而延续，每页都实时重验。

选定后在创建确认中展示真实迭代名称/编码，提交其真实 ID；创建时服务端再次检查同项目及可用状态。若期间已发布，保留需求草稿，请用户重新选择或跳过，不静默替换。失败按通用协议有界处理，404/HTML 说明目标版本可能尚未部署，不用网页 JWT、MCP 或数据库绕过。

<!-- contract-operation: developerAvailableIterations; sha256: eea9e32c8761d75249371a2fed69a48c3cb4d013e1582273f56888e1d9e14145; hash-input: sorted operation JSON; source: server/openapi.json; checked: 2026-11-24 -->
