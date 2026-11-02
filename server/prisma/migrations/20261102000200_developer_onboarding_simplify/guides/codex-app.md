# Codex App 接入教程

四步：装好并添加仓库 → 创建令牌 → 配置 MCP 与 Skill（每台机器一次）→ 验证并在会话中选择项目。
MCP 负责连接与身份，Skill 规定项目选择、需求读取、开发与回写流程。仓库不需要任何配置文件。

## 1. 安装登录并添加代码仓库

按[官方入门](https://developers.openai.com/codex/app/)安装并完成模型账号登录。模型账号与 AIFlow 组织令牌分别配置。

在 App 中添加目标本地代码仓库，在该项目下创建本地会话。使用新 worktree、容器或远程环境时，其中的用户目录可能不同，需要重新确认 MCP 与 Skill 是否生效。

## 2. 创建组织令牌

在本页上方创建组织令牌，立即保存只显示一次的明文。组织未开启接入时，请 Owner/Admin 到系统设置开启；仅需 AI 测试批次回写时勾选对应权限。

令牌接下来直接写入客户端配置，只保存在你的用户目录。不要写入仓库、Markdown、客户端对话或日志。

## 3. 配置 MCP 并安装 Skill（每台机器一次）

把下面内容合并到个人 ~/.codex/config.toml；Windows 通常在用户目录下 .codex/config.toml，设置了 CODEX_HOME 时用其配置目录。已有 aiflow 条目则编辑原条目，不要重复添加，并保留其他配置。App 与 CLI 在同一用户和配置环境下共用这份配置。

```toml
[mcp_servers.aiflow]
url = "{{mcpUrl}}"
http_headers = { Authorization = "Bearer afp_你的令牌" }
```

把 `afp_你的令牌` 替换为第 2 步的明文。若当前版本不接受字面请求头，改为环境变量方式：把该行换成 `bearer_token_env_var = "AIFLOW_TOKEN"`，并在 Windows 用户环境变量或 shell 配置中设置 AIFLOW_TOKEN，然后完全退出并重启 App。

保存后到 App 设置的 MCP 服务中确认 aiflow 已启用；只设置终端变量不会更新已经运行的 App。

Skill 同样安装在用户目录，一次即可。已有同名文件会被覆盖，更新时重跑即是最新版本。

### PowerShell 安装 Skill

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\.codex\skills\aiflow-development" | Out-Null
Invoke-WebRequest -Uri "{{skillDownloadUrl}}" -OutFile "$HOME\.codex\skills\aiflow-development\SKILL.md"
```

### macOS / Linux 安装 Skill

```shell
mkdir -p ~/.codex/skills/aiflow-development
curl --fail --show-error --location --output ~/.codex/skills/aiflow-development/SKILL.md "{{skillDownloadUrl}}"
```

若客户端版本未加载用户级技能，退回仓库级安装：在目标仓库执行同样下载，保存到 .agents/skills/aiflow-development/SKILL.md。也可[下载 Skill]({{skillDownloadUrl}}) 手动保存。

## 4. 验证并在会话中选择项目

在已配置的仓库中新建本地会话，检查 MCP 服务 aiflow 的连接状态；支持命令菜单的版本可输入 /mcp。在技能选择器中选择 aiflow-development，支持 $ 提及的版本也可输入 $aiflow-development。

先做只读验证：

```text
请使用 aiflow-development Skill
先调用 get_tenant_context 核对组织和我的身份，再列出我可以访问的项目及我的未完成任务数。先不要修改代码，也不要回写任务状态。
```

组织与身份核对一致后，再说明要做的项目和任务：

```text
开发【项目名称或编码】里的【任务编码或标题】。先读取需求、验收标准和需要的 PRD，按仓库规范实施并验证。回写前先展示改动摘要、实际检查和未验证项，等我确认。
```

没有绑定文件时，助手会在会话开始时列出你可访问的项目，等你选定后再继续。选择只在本次会话有效；如需固定，可在仓库根目录创建 .aiflow.json 写入 tenantId 和 projectId（可选，不含令牌）。

列表里有服务只说明已配置。成功标准是能读到正确组织、项目和本人任务。本接入使用个人令牌，不需要 OAuth 登录。

开始开发、继续或会话结束都不代表确认完成；助手展示结果并等你确认后，再到网页核对任务状态和记录。

## 5. 常见问题

- **401**：令牌已撤销、到期，或用户改密导致失效。重新创建令牌并更新客户端配置后完全重启 App；排查时不打印明文。
- **403**：组织未开启接入、组织资格失效或项目成员资格不足；管理员身份不自动获得项目内容，归档项目禁止业务写入。地址主机名与服务端 APP_ORIGIN 不一致也会返回 403。
- **超时 / 404**：检查地址是否以 /api/mcp 结尾、网络/VPN 与 HTTPS 证书。127.0.0.1 指客户端所在机器，WSL、容器和远程机器未必能访问浏览器所在主机。
- **看不到 Skill**：确认 ~/.codex/skills/aiflow-development/SKILL.md 存在且文件名正确；不支持用户级技能的版本改用仓库级 .agents/skills，并新建会话重试。
- **配置不更新**：在 App 设置中停用再启用 aiflow，或删除同名条目后重新添加；核对是否读了另一个 CODEX_HOME 的配置。
- **令牌明文丢失**：明文只显示一次，无法回读；撤销后重建。

官方用法核对日期：2026-11-02。界面与安装方式以官方现行说明为准。[MCP 官方文档](https://developers.openai.com/codex/mcp/) · [Skill 官方文档](https://developers.openai.com/codex/skills/)
