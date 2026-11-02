# Codex App 接入教程

按以下七步完成接入。终端命令在你自己的电脑执行；提示词在客户端对话中发送。MCP 连接 AIFlow，Skill 指导任务选择、开发和完成回写。

## 1. 安装登录并打开代码仓库

按[官方入门](https://developers.openai.com/codex/app/)安装并完成模型账号登录。模型账号与 AIFlow 个人组织令牌分别配置。

在 App 中添加目标本地代码仓库，创建该项目下的本地会话。使用新 worktree、容器或远程环境时，也要确保其中包含仓库绑定与 Skill 文件。


## 2. 创建令牌并设置环境变量

在本页上方创建个人组织令牌，立即保存只显示一次的明文。组织未开启接入时，请 Owner/Admin 到系统设置开启。仅需 AI 测试批次回写时勾选对应权限。

不要把明文写入仓库、Markdown、客户端对话或日志。以下输入不回显。

### Windows PowerShell

```powershell
$aiflowSecret = Read-Host '粘贴 AIFlow 令牌' -AsSecureString
$env:AIFLOW_TOKEN = [System.Net.NetworkCredential]::new('', $aiflowSecret).Password
Remove-Variable aiflowSecret
```

供桌面 App 使用时，可保存到当前 Windows 用户环境变量：
```powershell
[Environment]::SetEnvironmentVariable('AIFLOW_TOKEN', $env:AIFLOW_TOKEN, 'User')
```
完全退出并重新启动 App；仍读不到时注销并重新登录 Windows。只设置终端 $env 不会更新已经运行的 App。

### macOS / Linux / WSL（Bash 或 Zsh）

```shell
printf '粘贴 AIFlow 令牌（不回显）：'
read -r -s AIFLOW_TOKEN
export AIFLOW_TOKEN
printf '\n'
```

macOS 图形应用可设置 launchctl 环境后完全重启 App（仅适用于 macOS）：
```shell
launchctl setenv AIFLOW_TOKEN "$AIFLOW_TOKEN"
```
Linux 桌面按实际桌面环境配置应用的启动环境。临时变量不会自动传入其他终端、远程环境或已经运行的图形应用。

## 3. 配置 MCP 并安装 Skill

将下面内容合并到个人 ~/.codex/config.toml；Windows 通常为用户目录下 .codex/config.toml。设置 CODEX_HOME 时使用其配置目录。已有 aiflow 条目时编辑原条目，不重复添加；保留其他配置。相同用户和配置环境中的 App/CLI 可共用配置。

```toml
[mcp_servers.aiflow]
url = "{{mcpUrl}}"
bearer_token_env_var = "AIFLOW_TOKEN"
```

在 App 设置的 MCP 服务中确认启用 aiflow，保存后重启 MCP 服务或完全重启 App。
已安装 CLI 也可二选一用命令添加（已有条目不重复运行）：
```shell
codex mcp add aiflow --url "{{mcpUrl}}" --bearer-token-env-var AIFLOW_TOKEN
codex mcp list
```


在目标仓库根目录执行以下安装命令。已有同名文件时不覆盖，请先保留副本再手动更新。

### PowerShell 安装 Skill

```powershell
if (Test-Path -LiteralPath '.agents/skills/aiflow-development/SKILL.md') {
  Write-Host '已有同名 Skill，请先备份。'
} else {
  New-Item -ItemType Directory -Force -Path '.agents/skills/aiflow-development' | Out-Null
  Invoke-WebRequest -Uri "{{skillDownloadUrl}}" -OutFile '.agents/skills/aiflow-development/SKILL.md'
}
```

### macOS / Linux 安装 Skill

```shell
if [ -e .agents/skills/aiflow-development/SKILL.md ]; then
  printf '%s\n' '已有同名 Skill，请先备份。'
else
  mkdir -p .agents/skills/aiflow-development
  curl --fail --show-error --location --output .agents/skills/aiflow-development/SKILL.md "{{skillDownloadUrl}}"
fi
```

也可[下载统一 Skill]({{skillDownloadUrl}})，手动保存到 .agents/skills/aiflow-development/SKILL.md。

## 4. 保存仓库绑定

在仓库根目录创建 .aiflow.json。下方 tenantId 来自当前组织，projectId 必须换成你有权访问的真实项目 UUID，可从项目页面 URL 的 /projects/ 后取得；不是项目名称或任务编码。

```json
{
  "serverUrl": "{{mcpUrl}}",
  "tenantId": "{{tenantId}}",
  "projectId": "替换为当前仓库的项目ID",
  "tokenEnv": "AIFLOW_TOKEN"
}
```

MCP 配置与绑定中的服务地址应一致，生产使用 HTTPS。绑定文件只保存环境变量名称，不保存令牌明文。

## 5. 验证连接与 Skill

在已配置仓库新建本地会话，检查 MCP 服务 aiflow 的连接状态。支持命令菜单的版本可输入 /mcp。在技能选择器中选择 aiflow-development，支持 $ 提及的版本也可输入 $aiflow-development。

列表中有服务仅说明已配置。成功标准是能调用工具读取正确组织、项目和本人任务。本接入使用个人令牌，不需要 OAuth 登录。

## 6. 首次验证、选任务与完成回写
将以下提示词发送到客户端对话，先做只读验证：

```text
请使用 aiflow-development Skill
读取当前仓库 .aiflow.json，核对组织和项目，列出我本人未完成的可开发任务。先不要修改代码，也不要回写任务状态。
```

确认组织、项目和本人身份与网页一致后，再明确选择任务：

```text
请开发刚才列出的【替换为具体任务编码或标题】。先读取相关需求、验收标准和需要的 PRD，按仓库规范实施并验证。完成回写前先展示改动摘要、实际检查与未验证项，等待我对具体任务的明确确认。
```

没有任务时核对负责人和需求开发条件。开始开发、继续或会话结束不代表确认完成；助手展示结果后等待你确认，成功后在网页核对任务状态和记录。发生版本/资料变化须重读，结果未知时先回查，不盲目重复完成任务。

## 7. 常见问题

- **401**：检查启动环境中的 AIFLOW_TOKEN、到期/撤销及改密影响。必要时创建新令牌并重启客户端，排查时不打印明文。
- **403**：检查组织开关、组织资格和项目成员资格。管理员身份不自动获得所有项目内容；归档项目禁止业务写入。
- **超时 / 404**：检查地址是否以 /api/mcp 结尾、网络/VPN 与 HTTPS 证书。127.0.0.1 是客户端所在机器，WSL、容器、远程机器未必能访问浏览器所在主机。
- **找不到 Skill/绑定**：核对仓库、文件名 SKILL.md、对应目录；新会话重试，worktree 和远程环境也要实际存在这些文件。
- **配置不更新**：重新连接或重启，核对同名 MCP 是否被其他作用域覆盖、是否读了另一个用户/环境的配置。
- **令牌明文丢失**：明文离页/刷新后无法回读。核对列表，必要时撤销并重建。

官方用法核对日期：2026-11-02。界面和安装方式以官方现行说明为准。[MCP 官方文档](https://developers.openai.com/codex/mcp/) · [Skill 官方文档](https://developers.openai.com/codex/skills/)
