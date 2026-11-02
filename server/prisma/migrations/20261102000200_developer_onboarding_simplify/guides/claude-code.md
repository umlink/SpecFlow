# Claude Code CLI 接入教程

四步：装好并打开仓库 → 创建令牌 → 配置 MCP 与 Skill（每台机器一次）→ 验证并在会话中选择项目。
MCP 负责连接与身份，Skill 规定项目选择、需求读取、开发与回写流程。仓库不需要任何配置文件。

## 1. 安装登录并打开代码仓库

按[官方入门](https://code.claude.com/docs/en/quickstart)安装并完成模型账号登录。模型账号与 AIFlow 组织令牌分别配置。

安装后打开新终端，检查版本，再 cd 到你的仓库路径，在此目录启动客户端。Windows 原生与 WSL 的环境和用户目录分别配置。
```shell
claude --version
```

Windows 可使用 winget install Anthropic.ClaudeCode；其他系统按官方原生安装说明操作。

## 2. 创建组织令牌

在本页上方创建组织令牌，立即保存只显示一次的明文。组织未开启接入时，请 Owner/Admin 到系统设置开启；仅需 AI 测试批次回写时勾选对应权限。

令牌接下来直接写入客户端 MCP 配置，只保存在你的用户目录。不要写入仓库、Markdown、客户端对话或日志。

## 3. 配置 MCP 并安装 Skill（每台机器一次）

`--scope user` 写入用户目录，对本机所有仓库生效。已有同名配置时先移除再重加。

```shell
claude mcp add-json --scope user aiflow '{"type":"http","url":"{{mcpUrl}}","headers":{"Authorization":"Bearer afp_你的令牌"}}'
claude mcp list
```

把 `afp_你的令牌` 替换为第 2 步的明文，其余保持不变。令牌只存在于本机用户目录，不会提交到仓库。

Skill 同样安装在用户目录，一次即可。已有同名文件会被覆盖，更新时重跑即是最新版本。

### PowerShell 安装 Skill

```powershell
New-Item -ItemType Directory -Force -Path "$HOME\.claude\skills\aiflow-development" | Out-Null
Invoke-WebRequest -Uri "{{skillDownloadUrl}}" -OutFile "$HOME\.claude\skills\aiflow-development\SKILL.md"
```

### macOS / Linux / WSL 安装 Skill

```shell
mkdir -p ~/.claude/skills/aiflow-development
curl --fail --show-error --location --output ~/.claude/skills/aiflow-development/SKILL.md "{{skillDownloadUrl}}"
```

也可[下载 Skill]({{skillDownloadUrl}}) 手动保存到 ~/.claude/skills/aiflow-development/SKILL.md。

## 4. 验证并在会话中选择项目

在仓库目录启动客户端，对话内输入 /mcp 查看 aiflow 连接状态，使用 /aiflow-development 调用 Skill。首次启动按提示登录、信任目录并确认必要工具权限。

```shell
claude
```

先做只读验证：

```text
/aiflow-development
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

- **401**：令牌已撤销、到期，或用户改密导致失效。重新创建令牌并更新 MCP 配置；排查时不打印明文。
- **403**：组织未开启接入、组织资格失效或项目成员资格不足；管理员身份不自动获得项目内容，归档项目禁止业务写入。地址主机名与服务端 APP_ORIGIN 不一致也会返回 403。
- **超时 / 404**：检查地址是否以 /api/mcp 结尾、网络/VPN 与 HTTPS 证书。127.0.0.1 指客户端所在机器，WSL、容器和远程机器未必能访问浏览器所在主机。
- **看不到 Skill**：确认文件位于 ~/.claude/skills/aiflow-development/SKILL.md，文件名必须是 SKILL.md；开新会话重试。
- **配置不更新**：删除同名 MCP 后重新添加，核对是否被项目级 .mcp.json 覆盖。
- **令牌明文丢失**：明文只显示一次，无法回读；撤销后重建。

官方用法核对日期：2026-11-02。界面与安装方式以官方现行说明为准。[MCP 官方文档](https://code.claude.com/docs/en/mcp) · [Skill 官方文档](https://code.claude.com/docs/en/skills)
