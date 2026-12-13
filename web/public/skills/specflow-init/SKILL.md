---
name: specflow-init
description: 初始化当前项目的 SpecFlow 配置，保存网页复制的 origin/token JSON，并准备 Git 忽略和轻量项目地图。不联网。
metadata:
  version: 1.4.1
---

版本：`1.4.1`。

# SpecFlow 初始化

遵循 [执行边界](../specflow/references/execution.md#按需读取与复用) 的 init 分支及 [项目本地认证](../specflow/references/local-auth.md) 的“唯一认证配置”“校验、目录与保存”；已有且未变化的说明直接复用。

如有语义不明、逻辑不确定、规则冲突或扩散性假设，必须按执行边界中的强制澄清规则停下来，列清单并向用户确认，直至语义与方案明确。

1. 使用当前或用户指定项目目录。已有完整 `.specflow/config.json` 且没有新输入时复用；否则提示粘贴网页「复制配置」得到的完整 JSON，同时接收 origin 与 token，可选 webhookUrl 按本地认证规则保存。
2. 按本地认证规则校验配置，并在写入前检查 Git 跟踪与忽略状态。检查通过后原子保存配置。新 JSON 成对替换，取消、无效或写入失败保留原配置。
3. Git 项目先用 `git check-ignore -- .specflow/project-map.md` 确认路径已忽略，再准备轻量地图。优先引用现有 AGENTS.md、README 的模块、接口与测试入口，仅在缺失时查看顶层目录和应用清单。已有地图仍有效则复用。路径已被跟踪或忽略未生效时保留现有文件，说明地图准备受阻。
4. 分别报告配置保存或复用结果、项目地图就绪或受阻原因，并说明本次尚未登录。后续可调用 specflow-login，也可由业务入口按需认证。

全程离线，并且只按上述范围读取本地文件。安装时保留同级 `specflow/` 与共享引用文件。
