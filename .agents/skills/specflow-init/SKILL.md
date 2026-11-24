---
name: specflow-init
description: 在当前项目初始化 SpecFlow，接收网页复制的 origin/token JSON，保存 .specflow/config.json 并配置 Git 忽略。只准备本地配置，不登录、不扫描工程。
metadata:
  version: 4.0.0
---

版本：`4.0.0`。

# SpecFlow 初始化

遵循 [执行边界](../specflow/references/execution.md#按需读取与复用) 的 init 分支及 [项目本地认证](../specflow/references/local-auth.md) 的“唯一认证配置”“校验、目录与保存”；已有且未变化的说明直接复用。

如有语义不明、逻辑不确定、规则冲突或扩散性假设，必须按执行边界中的强制澄清规则停下来，列清单并向用户确认，直至语义与方案明确。

1. 使用当前或用户指定项目目录。已有完整 `.specflow/config.json` 且没有新输入时复用；否则提示粘贴网页「复制配置」得到的完整 JSON，同时接收 origin 与 token。
2. 按本地认证规则校验，准备 `.specflow/` 和根 `.gitignore` 的 `/.specflow/` 忽略规则，再原子保存配置。新 JSON 成对替换，取消、无效或写入失败保留原配置。
3. 报告文件就绪结果；保存不代表登录成功。可继续调用 specflow-login，也可由业务入口在需要时认证。

不联网、不查询业务对象、不扫描工程、不创建客户端脚本。安装时保留同级 `specflow/` 与共享引用文件。
