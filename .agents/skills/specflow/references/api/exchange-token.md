# 兑换开发者会话

- 方法与路径：`POST /api/developer/token`
- operationId：`exchangeDeveloperToken`
- 性质：认证；Content-Type：`application/json`。
- 鉴权：工具侧注入组织 PAT。
- 公共传输、确认、错误决策与恢复规则见 [通用协议](../protocol.md)。

## 固定请求模板

按 [填值与发送规则](../request-building.md) 替换整个占位值，保留原生类型；未提供的可选字段删除，业务条件必需字段不能省略。以下元数据不进入业务 JSON。

```json
{
  "method": "POST",
  "path": "/api/developer/token",
  "auth": "pat",
  "format": "json",
  "body": {}
}
```

projectId、对象 ID、稳定键、分页和用户过滤的公共来源见 [固定来源](../request-building.md#常用值的固定来源)；本接口分支如下：

| 变量        | 固定取值来源与缺失处理                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------ |
| auth / body | auth=pat：工具内部读取 .specflow/config.json 的 token，并使用同一配置的 origin；body 始终是 {}。 |

## 调用前

按 [本地认证](../local-auth.md) 在工具内部读取当前项目 `.specflow/config.json`，取 token 中用户授权 PAT，目标取同一配置的 origin。Authorization 不回显，不能用网页 accessToken。组织由 PAT 决定，不在 body 传 tenantId。

## 请求字段

JSON body 为 `{}`，不添加组织或其他参数。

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

<!-- contract-operation: exchangeDeveloperToken; sha256: 4caaeecfb35b0ed39b26947ad35450489b9260466c2dfed1192a22e0707e01bb; source: server/openapi.json; checked: 2026-11-11 -->
