# Codex CLI 接入教程

把下面的「接入指令」整段复制给任意能读写本机文件的编码助手，它会合并 MCP 配置、安装 Skill、自检，并在最后提醒你重启终端。指令里的组织令牌与地址已按当前页面自动填好。

## 接入指令（复制给 AI）

```text
请在本机完成 AIFlow MCP 接入，按顺序执行，不要询问我令牌，令牌已给在下面。

客户端：Codex CLI（用户级配置）
服务地址：{{mcpUrl}}
组织令牌：{{token}}
配置文件：~/.codex/config.toml（Windows 为 %USERPROFILE%\.codex\config.toml）
Skill 目标路径：~/.codex/skills/aiflow-development/SKILL.md
Skill 下载地址：{{skillDownloadUrl}}

步骤
1. 编辑配置文件（不存在则创建），在末尾追加：
   [mcp_servers.aiflow]
   url = "{{mcpUrl}}"
   http_headers = { Authorization = "Bearer {{token}}" }
   已有 [mcp_servers.aiflow] 时替换该段，不要重复添加，保留其他配置与其他 MCP 条目。
2. 下载 Skill 到目标路径，父目录不存在时创建；已有同名文件直接覆盖。
3. 自检：codex mcp list 输出中包含 aiflow；Skill 文件存在且非空。若 codex 命令不存在，只报告「CLI 未安装或不在 PATH」，不要伪造结果。
4. 汇报：写入的配置段（令牌只保留前 12 位，其余用 … 代替）、Skill 路径与字节数、自检结果。
5. 最后单独一行固定输出：请重启终端（或完全退出并重开 App），然后在新会话输入 /mcp 确认连接。

失败处理
- 客户端报配置无法解析：说明 http_headers 可能不被当前版本接受，停止并把上面两行改成
  bearer_token_env_var = "AIFLOW_TOKEN"，提醒我手动设置该环境变量后重启；不要自行猜测其他字段。
- 401：令牌无效或已撤销。停止并说明。
- 403：地址主机名与服务端不一致，或组织未开启接入。停止并说明。

边界
- 只写用户目录下的客户端配置与 Skill 文件。不要写入任何代码仓库，不创建 .aiflow.json，不提交。
- 不要修改项目源码，不运行构建或测试。
```

## 手动配置（不想交给 AI 时）

在 `~/.codex/config.toml` 追加两行，然后下载 Skill：

```toml
[mcp_servers.aiflow]
url = "{{mcpUrl}}"
http_headers = { Authorization = "Bearer {{token}}" }
```

```shell
mkdir -p ~/.codex/skills/aiflow-development
curl --fail --show-error --location --output ~/.codex/skills/aiflow-development/SKILL.md "{{skillDownloadUrl}}"
```

若当前版本不接受字面请求头，把 `http_headers` 那行换成 `bearer_token_env_var = "AIFLOW_TOKEN"`，并在用户环境变量里设好同名变量后完全重启客户端。版本未加载用户级技能时，可把同一文件放到仓库的 `.agents/skills/aiflow-development/SKILL.md`。

## 验证

重启终端后打开新会话，输入 `/mcp` 查看 aiflow 连接状态，再用 `$aiflow-development` 或 `/skills` 唤起 Skill，发一句只读验证：

```text
$aiflow-development
先调用 get_tenant_context 核对组织和我的身份，再列出我可以访问的项目及我的未完成任务数。先不要修改代码，也不要回写状态。
```

组织与身份一致后，再说明要做的项目和任务：

```text
开发【项目名称或编码】里的【任务编码或标题】。先读取需求、验收标准和需要的 PRD，按仓库规范实施并验证。回写前展示改动摘要、实际检查与未验证项，等我确认。
```

仓库不需要任何配置文件；项目在会话开始时由 `list_my_projects` 列出并由你选定，只在本次会话有效。

## 常见问题

- **401**：令牌已撤销、到期，或用户改密后失效。重新创建令牌并更新配置。
- **403**：组织未开启接入、项目成员资格不足，或地址主机名与服务端 APP_ORIGIN 不一致。
- **超时 / 404**：地址必须以 `/api/mcp` 结尾；127.0.0.1 指客户端所在机器，WSL 与容器未必能访问宿主机。
- **看不到 Skill**：确认 `~/.codex/skills/aiflow-development/SKILL.md` 存在且文件名正确；不支持用户级技能的版本改用仓库级 `.agents/skills`。
- **配置不更新**：删除同名条目后重新添加，核对是否读了另一个 `CODEX_HOME` 的配置。

官方用法核对日期：2026-11-02。界面与安装方式以官方现行说明为准。[MCP 官方文档](https://developers.openai.com/codex/mcp/) · [Skill 官方文档](https://developers.openai.com/codex/skills/)
