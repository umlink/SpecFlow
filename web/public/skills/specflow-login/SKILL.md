---
name: specflow-login
description: 使用网页复制的 origin/token JSON 或当前项目 .specflow/config.json 登录 SpecFlow。自动准备目录与 Git 忽略，仅兑换会话并核对本人，不扫描项目代码。
---

# SpecFlow 登录

先读 [执行边界](../specflow/references/execution.md) 和 [项目本地认证](../specflow/references/local-auth.md)。需要 HTTP 时读 [固定请求构造](../specflow/references/request-building.md) 与 [通用协议](../specflow/references/protocol.md)，复用当前会话已读说明和传输方式。

1. 新 JSON 按本地认证规则校验并成对保存到 `.specflow/config.json`，先确保 `/.specflow/` 已被 Git 忽略。未提供新值时复用完整配置；缺失或不完整时仅提示粘贴网页「复制配置」得到的完整 JSON，不分开询问地址与 Token。
2. 工具内部从同一配置读取 origin 与 PAT token，按 [兑换会话](../specflow/references/api/exchange-token.md) 和 [核对本人](../specflow/references/api/get-context.md) 顺序执行两个认证请求。短期 accessToken 留在工具侧，不覆盖配置中的 PAT。
3. 两个响应均成功后报告用户、组织和期限，结束；失败时说明脱敏原因，保留本地配置，不扫描工程或循环登录。

只操作指定认证文件和两个认证接口，不执行项目查询、仓库绑定、依赖检查或业务写入。安装时保留同级 `specflow/`。
