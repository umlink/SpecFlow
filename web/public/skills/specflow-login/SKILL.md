---
name: specflow-login
description: 使用网页复制的 origin/token JSON 或当前项目 .specflow/config.json 登录 SpecFlow。自动准备目录与 Git 忽略，兑换会话并核对本人，登录后可单次检查 Skill 更新，不扫描项目代码。
metadata:
  version: 1.5.0
---

版本：`1.5.0`。

# SpecFlow 登录

按 [执行边界](../specflow/references/execution.md#按需读取与复用) 的 login 分支和 [本地认证](../specflow/references/local-auth.md) 准备认证。首次 HTTP 只读所需传输/协议段落及下面两个接口模板，后续复用已有说明和传输方式，不加载业务接口。

如有语义不明、逻辑不确定、规则冲突或扩散性假设，必须按执行边界中的强制澄清规则停下来，列清单并向用户确认，直至语义与方案明确。

1. 新 JSON 按本地认证规则校验，写入前检查 Git 跟踪与忽略状态，按本地认证规则处理可选 webhookUrl，再将认证字段成对保存到 `.specflow/config.json`。检查失败时在本步结束，保留原配置。未提供新值时复用完整配置；缺失或不完整时仅提示粘贴网页「复制配置」得到的完整 JSON。
2. 工具内部从同一配置读取 origin 与 PAT token，按 [兑换会话](../specflow/references/api/exchange-token.md) 和 [核对本人](../specflow/references/api/get-context.md) 顺序执行两个认证请求。短期 accessToken 留在工具侧，不覆盖配置中的 PAT。
3. 两个响应均成功后报告用户、组织、期限及当前 Skill 版本；按 [版本规则](../specflow/references/version.md) 在本宿主会话尚未检查时无凭据读取一次公开发布元数据，有新版才提示。版本检查失败不影响已成功登录。认证失败仍按原规则停止，不循环登录。

只操作指定认证文件、两个认证接口及允许的单次公开版本检查，不执行项目查询、仓库绑定、依赖检查或业务写入。安装时保留同级 `specflow/`。
