# Claude Code · SpecFlow 接入

当前仅提供 SpecFlow REST Skill，MCP 服务已禁用。

## 安装完整 Skill

将 [SKILL.md]({{skillDownloadUrl}}) 保存到 ~/.claude/skills/specflow/SKILL.md，将 [aiflow.mjs]({{skillScriptDownloadUrl}}) 保存到同一目录的 scripts/aiflow.mjs。需要 Node.js 22.22.3+。

```sh
mkdir -p ~/.claude/skills/specflow/scripts
curl --fail --show-error --location "{{skillDownloadUrl}}" --output ~/.claude/skills/specflow/SKILL.md
curl --fail --show-error --location "{{skillScriptDownloadUrl}}" --output ~/.claude/skills/specflow/scripts/aiflow.mjs
```

Windows PowerShell 可使用上方通用安装说明，并选择相应客户端目录。无需配置 MCP。

## 登录与核对

在自己的交互终端执行，按提示隐藏输入本页创建的组织 PAT；不要将令牌写进命令、聊天或仓库。

```sh
node ~/.claude/skills/specflow/scripts/aiflow.mjs login --url "{{platformUrl}}"
node ~/.claude/skills/specflow/scripts/aiflow.mjs whoami
node ~/.claude/skills/specflow/scripts/aiflow.mjs projects --all
```

重新加载 Skill 后，使用 specFlow-init 核对组织，再说明项目和工作范围。specFlow-plan 分析已有需求并规划；specFlow-author 创建需求和资料；导入/完成须确认具体内容。执行任务前先生成并保存该任务独立的 Markdown 技术方案，回读后再开始；完成前展示真实验证结果。

组织/PAT/项目权限仍实时校验；项目归档只读，缺陷关闭由人工完成。
