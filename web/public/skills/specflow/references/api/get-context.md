# 核对本人和组织

- 方法与路径：`POST /api/developer/context`
- operationId：`developerContext`
- 性质：只读；Content-Type：`application/json`。
- 鉴权：工具侧注入开发者 accessToken，实时校验身份及组织/项目资格。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

已兑换开发者 accessToken，body 必须为空对象。

## 请求字段

JSON body 为 `{}`，不添加组织或其他参数。

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段              | 结构                                                     |
| ---------------------- | -------------------------------------------------------- |
| `tenant`               | object；字段：id, name, status                           |
| `userId`               | string (uuid)                                            |
| `userDisplayName`      | string / null                                            |
| `token`                | object / null；字段：name, expiresAt, allowTestExecution |
| `readableProjectCount` | integer                                                  |

读取 userId、tenant.id、token.expiresAt、readableProjectCount；核对平台、组织和本人。token.allowTestExecution 的历史字段不表示当前开放 AI 测试接口。

## 失败与恢复

只读错误按通用协议有界重试；分页失败不得报告全量成功，无权或来源变化停止该范围读取。

<!-- contract-operation: developerContext; sha256: 3d56534e907027b97dcca34800883b0b2d380b81231d678b2bb12395d587c0c7; source: server/openapi.json; checked: 2026-11-11 -->
