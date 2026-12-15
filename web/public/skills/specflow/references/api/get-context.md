# 核对本人和组织

只读。

## 固定请求模板

```json
{
  "method": "POST",
  "path": "/api/developer/context",
  "auth": "developer",
  "format": "json",
  "body": {}
}
```

参数来源

- `auth / body` auth=developer：复用已兑换的短期会话；body 始终是 {}，无模板变量。

## 调用前

已兑换开发者 accessToken，body 必须为空对象。

## 请求字段

JSON body 为 `{}`，不添加组织或其他参数。

## 成功数据与后续操作

`data` 字段

- `tenant` object；字段：id, name, status
- `userId` string (uuid)
- `userDisplayName` string / null
- `token` object / null；字段：name, expiresAt
- `readableProjectCount` integer

读取 userId、tenant.id、token.expiresAt、readableProjectCount；核对平台、组织和本人。登录不拉取项目或测试数据，仅按[版本规则](../version.md)检查更新。

## 失败与恢复

只读重试见[错误决策](../protocol.md#错误决策)。
