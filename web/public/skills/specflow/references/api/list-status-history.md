# 按对象读取状态历史

- 方法与路径：`POST /api/developer/status-history/query`
- operationId：`developerStatusHistory`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

documentType 仅 requirement/task/defect，按选定对象查询。

## 请求字段

| 字段         | 必填 | 类型          | 限制/默认                            |
| ------------ | ---- | ------------- | ------------------------------------ |
| documentType | 是   | string        | 枚举 "requirement", "task", "defect" |
| documentId   | 是   | string (uuid) | 见业务规则                           |
| limit        | 否   | integer       | 最小 1；最大 100；默认 `20`          |
| cursor       | 否   | string        | 最多字符 2048                        |
| projectId    | 是   | string (uuid) | 见业务规则                           |

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{
  "projectId": "01900000-0000-7000-8000-000000000001",
  "documentType": "task",
  "documentId": "01900000-0000-7000-8000-000000000003",
  "limit": 20
}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段  | 结构                                                                |
| ---------- | ------------------------------------------------------------------- |
| `items`    | array<object>；元素字段：id, fromStatus, toStatus, actor, createdAt |
| `total`    | integer                                                             |
| `pageInfo` | object；字段：nextCursor, hasMore                                   |

items/total/pageInfo 是状态迁移历史，不等于正文版本历史或通用请求提交回执；不能用缺少历史证明未知写入未发生。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerStatusHistory; sha256: 96545ea87ac55e34e52e0f5f18a698d4dd757dbf3a4dd51365d92ed46591cf6f; source: server/openapi.json; checked: 2026-11-11 -->
