# 查询本人有权项目

- 方法与路径：`POST /api/developer/projects/query`
- operationId：`developerProjects`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

组织由身份决定；status 只能 active 或 archived，归档可读不表示可写。

## 请求字段

| 字段   | 必填 | 类型    | 限制/默认                                  |
| ------ | ---- | ------- | ------------------------------------------ |
| status | 否   | string  | 枚举 "active", "archived"；默认 `"active"` |
| limit  | 否   | integer | 最小 1；最大 50；默认 `20`                 |
| cursor | 否   | string  | 最多字符 2048                              |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "status": "active",
  "limit": 20
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                                    |
| ---------- | --------------------------------------------------------------------------------------- |
| `items`    | array<object>；元素字段：id, key, name, status, version, updatedAt, role, openTaskCount |
| `total`    | integer                                                                                 |
| `pageInfo` | object；字段：hasMore, nextCursor                                                       |
| `readOnly` | boolean                                                                                 |

data.items 是项目候选，含 id/key/name/status/version/role/openTaskCount；按 pageInfo 续页，多候选请用户选择，任务数只是提示。成功后按选择读取目标对象。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerProjects; sha256: 7fa5ce7038346cffcb7f7d23e32fd49d9eab9f7ed49c76a9684426ffdf90bd97; source: server/openapi.json; checked: 2026-11-11 -->
