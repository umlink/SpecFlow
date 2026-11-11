# 兑换开发者会话

- 方法与路径：`POST /api/developer/token`
- operationId：`exchangeDeveloperToken`
- 性质：认证；Content-Type：`application/json`。
- 鉴权：工具侧注入组织 PAT。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 调用前

用户在宿主安全输入处配置 PAT；Authorization 由工具侧注入 PAT，不能用网页 accessToken。组织由 PAT 决定，不在 body 传 tenantId。

## 请求字段

JSON body 为 `{}`，不添加组织或其他参数。

## 请求示例

示例仅说明结构，ID、版本、指纹及键必须替换为真实读取/生成值；不得原样提交。

```json
{}
```

## 成功数据与后续操作

HTTP 200 且业务外壳成功后读取 `data`，不直接把整个响应当业务对象。

| data 字段         | 结构               |
| ----------------- | ------------------ |
| `accessToken`     | string             |
| `tokenType`       | string             |
| `expiresIn`       | integer            |
| `expiresAt`       | string (date-time) |
| `userId`          | string (uuid)      |
| `tenantId`        | string (uuid)      |
| `personalTokenId` | string (uuid)      |

响应 accessToken、tokenType、expiresIn、expiresAt、userId、tenantId、personalTokenId。Token 留在工具侧，模型只读取脱敏身份/期限。接着调用 get-context。未知响应不视为已登录；最多一次重新兑换，保留已有未决业务请求。

## 失败与恢复

错误凭据/失权停止；短期会话过期仅在父 PAT 有效时最多重新兑换一次。兑换请求不能用来恢复业务写入结果；续期核对同一身份，输出不含 Token。

<!-- contract-operation: exchangeDeveloperToken; sha256: 67c13a03d91198553cc15e0eb8c42852cfb768ec5cc8e090a3443c850a35f313; source: server/openapi.json; checked: 2026-11-11 -->
