---
name: specflow-login
description: 使用用户提供或当前项目保存的 AIFlow 授权 Token 登录 SpecFlow。自动准备 .specflow/accessToken.txt 和 Git 忽略，仅兑换会话并核对本人，不扫描项目代码。
---

# SpecFlow 登录

先读 [执行边界](../specflow/references/execution.md)；只执行当前入口和当前步骤允许的必要动作。

需要 HTTP 时使用 [固定请求构造](../specflow/references/request-building.md)；当前会话复用一种传输方式，只填当前接口模板，不重新设计请求。

按 [项目本地认证](../specflow/references/local-auth.md) 顺序执行，HTTP 规则见 [通用协议](../specflow/references/protocol.md)。引用路径相对于本 Skill 目录，安装时保留同级 `specflow/`。

1. 创建或复用当前项目 `.specflow/`，确保根 `.gitignore` 包含 `/.specflow/`。
2. 用户已输入授权 Token 时直接保存至 `.specflow/accessToken.txt`；没有新输入则复用该文件，文件缺失/空值才询问。只接受 PAT，不将网页 JWT 当作组织授权 Token。
3. 平台 origin 已知则直接使用，只有缺失时才询问；从文件在工具内部注入 PAT，按 [兑换会话](../specflow/references/api/exchange-token.md) 和 [核对本人](../specflow/references/api/get-context.md) 完成登录。
4. 报告登录用户、组织和期限，结束。明确区分“文件已保存”和“登录已验证”；认证失败不扫描项目、不循环登录。

本命令只允许上述本地文件操作和两个认证相关接口。普通登录不执行项目查询、工程分析、仓库绑定、依赖检查或任何业务写入。短期会话不写入 PAT 文件。
