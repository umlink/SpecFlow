---
name: specflow-init
description: 在当前项目初始化 SpecFlow 本地目录并保存用户授权 Token。用于首次接入和初始化 .specflow；只准备本地文件，不登录、不扫描工程。
---

# SpecFlow 初始化

先读 [执行边界](../specflow/references/execution.md)；只执行当前入口和当前步骤允许的必要动作。

先读 [项目本地认证](../specflow/references/local-auth.md)，只执行其中“目录与忽略规则”和“输入与保存授权 Token”。引用路径相对于本 Skill 目录，安装时保留同级 `specflow/`。

1. 以用户明确指定的项目目录或当前工作目录为根，创建或复用 `.specflow/`，自动将 `/.specflow/` 加入根 `.gitignore`，已有规则保持不变。
2. 提示用户输入授权 Token，再将实际 Token 保存到 `.specflow/accessToken.txt`；也可提示用户自行保存。已提供则直接保存，已有非空文件且没有新输入则复用。
3. 简短报告本地目录与文件是否就绪；仅保存 Token 不代表登录成功。提示可继续使用 `specflow-login` 验证登录，或开始业务命令。

初始化不发网络请求、不列项目、不探测宿主/仓库/工具版本、不创建业务对象。用户取消时停止后续步骤；创建过的目录与忽略规则可以保留。
