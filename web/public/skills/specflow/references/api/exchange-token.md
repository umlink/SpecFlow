# 兑换开发者会话

认证，工具侧注入组织 PAT。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/token",
  "auth": "pat",
  "format": "json",
  "body": {}
}
```

参数来源

- `auth / body` auth=pat：工具内部读取 .specflow/config.json 的 token，并使用同一配置的 origin；body 始终是 {}。

## 调用前

按 [本地认证](../local-auth.md) 在工具内部读取当前项目 `.specflow/config.json`，取 token 中用户授权 PAT，目标取同一配置的 origin。Authorization 不回显，不能用网页 accessToken。组织由 PAT 决定，不在 body 传 tenantId。

## 请求字段

JSON body 为 `{}`，不添加组织或其他参数。

## 成功数据与后续操作

`data` 字段

- `accessToken` string
- `tokenType` string
- `expiresIn` integer
- `expiresAt` string (date-time)
- `userId` string (uuid)
- `tenantId` string (uuid)
- `personalTokenId` string (uuid)
- `capabilities` string[]，仅在工具侧随本次会话保留，续期整体替换。requirementSync 用于需求同步，taskContextSync 用于任务合并读取，taskStatusScopes 用于本人任务状态范围。忽略未知名称。旧服务未返回此字段时能力未知，不根据 Skill 发布版本猜测。

响应 accessToken、tokenType、expiresIn、expiresAt、userId、tenantId、personalTokenId。Token 留在工具侧，模型只读取脱敏身份/期限。接着调用 get-context。未知响应不视为已登录；最多一次重新兑换，保留已有未决业务请求。

## 失败与恢复

错误凭据/失权停止；短期会话过期仅在父 PAT 有效时最多重新兑换一次。兑换请求不能用来恢复业务写入结果；续期核对同一身份，输出不含 Token。
