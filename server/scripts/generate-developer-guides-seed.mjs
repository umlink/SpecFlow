// Initial data only. Later edits are maintained in the database, never overwritten by startup.
// Superseded by 20261102000200_developer_onboarding_simplify. Re-running rewrites an already
// applied migration with the old seven-step text; keep this file as the historical seed only.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = new URL(
  '../prisma/migrations/20261102000100_developer_client_guides/',
  import.meta.url,
);
const clients = [
  {
    type: 'codex-app',
    name: 'Codex App',
    directory: '.agents/skills',
    invocation: '请使用 aiflow-development Skill',
    config: 'codex',
    id: '019a4320-0000-7000-8000-000000000001',
  },
  {
    type: 'codex-cli',
    name: 'Codex CLI',
    directory: '.agents/skills',
    invocation: '$aiflow-development',
    config: 'codex',
    id: '019a4320-0000-7000-8000-000000000002',
  },
  {
    type: 'claude-code',
    name: 'Claude Code CLI',
    directory: '.claude/skills',
    invocation: '/aiflow-development',
    config: 'claude',
    id: '019a4320-0000-7000-8000-000000000003',
  },
];
const fence = (language, source) => '\n```' + language + '\n' + source + '\n```\n';
for (const [index, client] of clients.entries()) {
  const app = client.type === 'codex-app';
  const claude = client.config === 'claude';
  const destination = client.directory + '/aiflow-development/SKILL.md';
  const configuration = claude
    ? JSON.stringify(
        {
          mcpServers: {
            aiflow: {
              type: 'http',
              url: '{{mcpUrl}}',
              headers: { Authorization: 'Bearer ${AIFLOW_TOKEN}' },
            },
          },
        },
        null,
        2,
      )
    : '[mcp_servers.aiflow]\nurl = "{{mcpUrl}}"\nbearer_token_env_var = "AIFLOW_TOKEN"';
  const official = claude
    ? 'https://code.claude.com/docs/en/'
    : 'https://developers.openai.com/codex/';
  const markdown = `# ${client.name} 接入教程

按以下七步完成接入。终端命令在你自己的电脑执行；提示词在客户端对话中发送。MCP 连接 AIFlow，Skill 指导任务选择、开发和完成回写。

## 1. 安装登录并打开代码仓库

按[官方入门](${official}${claude ? 'quickstart' : app ? 'app/' : 'cli/'})安装并完成模型账号登录。模型账号与 AIFlow 个人组织令牌分别配置。

${app ? '在 App 中添加目标本地代码仓库，创建该项目下的本地会话。使用新 worktree、容器或远程环境时，也要确保其中包含仓库绑定与 Skill 文件。' : `安装后打开新终端，检查版本，再执行 cd 你的仓库路径。在此目录启动客户端。Windows 原生与 WSL 的环境和用户目录分别配置。${fence('shell', (claude ? 'claude' : 'codex') + ' --version')}`}
${claude ? 'Windows 可使用 winget install Anthropic.ClaudeCode；其他系统按官方原生安装说明操作。' : ''}

## 2. 创建令牌并设置环境变量

在本页上方创建个人组织令牌，立即保存只显示一次的明文。组织未开启接入时，请 Owner/Admin 到系统设置开启。仅需 AI 测试批次回写时勾选对应权限。

不要把明文写入仓库、Markdown、客户端对话或日志。以下输入不回显。

### Windows PowerShell
${fence('powershell', "$aiflowSecret = Read-Host '粘贴 AIFlow 令牌' -AsSecureString\n$env:AIFLOW_TOKEN = [System.Net.NetworkCredential]::new('', $aiflowSecret).Password\nRemove-Variable aiflowSecret")}
${app ? `供桌面 App 使用时，可保存到当前 Windows 用户环境变量：${fence('powershell', "[Environment]::SetEnvironmentVariable('AIFLOW_TOKEN', $env:AIFLOW_TOKEN, 'User')")}完全退出并重新启动 App；仍读不到时注销并重新登录 Windows。只设置终端 $env 不会更新已经运行的 App。` : `在同一个 PowerShell 窗口启动 ${client.name}，关闭窗口后临时变量失效，下次重新设置。`}

### macOS / Linux / WSL（Bash 或 Zsh）
${fence('shell', "printf '粘贴 AIFlow 令牌（不回显）：'\nread -r -s AIFLOW_TOKEN\nexport AIFLOW_TOKEN\nprintf '\\n'")}
${app ? `macOS 图形应用可设置 launchctl 环境后完全重启 App（仅适用于 macOS）：${fence('shell', 'launchctl setenv AIFLOW_TOKEN "$AIFLOW_TOKEN"')}Linux 桌面按实际桌面环境配置应用的启动环境。临时变量不会自动传入其他终端、远程环境或已经运行的图形应用。` : '在同一个终端窗口启动客户端，变量不会自动传入其他终端、容器或远程电脑。'}

## 3. 配置 MCP 并安装 Skill

${claude ? '在代码仓库根目录创建或合并 .mcp.json，保留其他 MCP 服务。首次使用按客户端提示确认项目 MCP。环境变量引用保留原样，不替换为明文令牌。' : '将下面内容合并到个人 ~/.codex/config.toml；Windows 通常为用户目录下 .codex/config.toml。设置 CODEX_HOME 时使用其配置目录。已有 aiflow 条目时编辑原条目，不重复添加；保留其他配置。相同用户和配置环境中的 App/CLI 可共用配置。'}
${fence(claude ? 'json' : 'toml', configuration)}
${app ? '在 App 设置的 MCP 服务中确认启用 aiflow，保存后重启 MCP 服务或完全重启 App。' : ''}
${!claude ? `已安装 CLI 也可二选一用命令添加（已有条目不重复运行）：${fence('shell', 'codex mcp add aiflow --url "{{mcpUrl}}" --bearer-token-env-var AIFLOW_TOKEN\ncodex mcp list')}` : ''}

在目标仓库根目录执行以下安装命令。已有同名文件时不覆盖，请先保留副本再手动更新。

### PowerShell 安装 Skill
${fence('powershell', `if (Test-Path -LiteralPath '${destination}') {\n  Write-Host '已有同名 Skill，请先备份。'\n} else {\n  New-Item -ItemType Directory -Force -Path '${client.directory}/aiflow-development' | Out-Null\n  Invoke-WebRequest -Uri "{{skillDownloadUrl}}" -OutFile '${destination}'\n}`)}
### macOS / Linux 安装 Skill
${fence('shell', `if [ -e ${destination} ]; then\n  printf '%s\\n' '已有同名 Skill，请先备份。'\nelse\n  mkdir -p ${client.directory}/aiflow-development\n  curl --fail --show-error --location --output ${destination} "{{skillDownloadUrl}}"\nfi`)}
也可[下载统一 Skill]({{skillDownloadUrl}})，手动保存到 ${destination}。

## 4. 保存仓库绑定

在仓库根目录创建 .aiflow.json。下方 tenantId 来自当前组织，projectId 必须换成你有权访问的真实项目 UUID，可从项目页面 URL 的 /projects/ 后取得；不是项目名称或任务编码。
${fence('json', JSON.stringify({ serverUrl: '{{mcpUrl}}', tenantId: '{{tenantId}}', projectId: '替换为当前仓库的项目ID', tokenEnv: 'AIFLOW_TOKEN' }, null, 2))}
MCP 配置与绑定中的服务地址应一致，生产使用 HTTPS。绑定文件只保存环境变量名称，不保存令牌明文。

## 5. 验证连接与 Skill

${app ? '在已配置仓库新建本地会话，检查 MCP 服务 aiflow 的连接状态。支持命令菜单的版本可输入 /mcp。在技能选择器中选择 aiflow-development，支持 $ 提及的版本也可输入 $aiflow-development。' : `在仓库终端检查配置并启动客户端：${fence('shell', (claude ? 'claude' : 'codex') + ' mcp list\n' + (claude ? 'claude' : 'codex'))}首次启动按提示登录、信任目录并确认必要工具权限。在客户端对话输入 /mcp 查看连接，${claude ? '使用 /aiflow-development 调用 Skill。' : '使用 /skills 或 $aiflow-development 调用 Skill。'}`}

列表中有服务仅说明已配置。成功标准是能调用工具读取正确组织、项目和本人任务。本接入使用个人令牌，不需要 OAuth 登录。

## 6. 首次验证、选任务与完成回写
将以下提示词发送到客户端对话，先做只读验证：
${fence('text', client.invocation + '\n读取当前仓库 .aiflow.json，核对组织和项目，列出我本人未完成的可开发任务。先不要修改代码，也不要回写任务状态。')}
确认组织、项目和本人身份与网页一致后，再明确选择任务：
${fence('text', '请开发刚才列出的【替换为具体任务编码或标题】。先读取相关需求、验收标准和需要的 PRD，按仓库规范实施并验证。完成回写前先展示改动摘要、实际检查与未验证项，等待我对具体任务的明确确认。')}
没有任务时核对负责人和需求开发条件。开始开发、继续或会话结束不代表确认完成；助手展示结果后等待你确认，成功后在网页核对任务状态和记录。发生版本/资料变化须重读，结果未知时先回查，不盲目重复完成任务。

## 7. 常见问题

- **401**：检查启动环境中的 AIFLOW_TOKEN、到期/撤销及改密影响。必要时创建新令牌并重启客户端，排查时不打印明文。
- **403**：检查组织开关、组织资格和项目成员资格。管理员身份不自动获得所有项目内容；归档项目禁止业务写入。
- **超时 / 404**：检查地址是否以 /api/mcp 结尾、网络/VPN 与 HTTPS 证书。127.0.0.1 是客户端所在机器，WSL、容器、远程机器未必能访问浏览器所在主机。
- **找不到 Skill/绑定**：核对仓库、文件名 SKILL.md、对应目录；新会话重试，worktree 和远程环境也要实际存在这些文件。
- **配置不更新**：重新连接或重启，核对同名 MCP 是否被其他作用域覆盖、是否读了另一个用户/环境的配置。
- **令牌明文丢失**：明文离页/刷新后无法回读。核对列表，必要时撤销并重建。

官方用法核对日期：2026-11-02。界面和安装方式以官方现行说明为准。[MCP 官方文档](${official}mcp${claude ? '' : '/'}) · [Skill 官方文档](${official}skills${claude ? '' : '/'})
`;
  await mkdir(new URL('guides/', root), { recursive: true });
  await writeFile(new URL(`guides/${client.type}.md`, root), markdown);
  client.markdown = markdown;
  client.sortOrder = index * 10;
}
const path = new URL('migration.sql', root);
const ddl = (await readFile(path, 'utf8')).split('-- Initial client guide data')[0].trimEnd();
// Hex UTF-8 literals avoid SQL mode/backslash escaping differences for shell snippets.
const value = (text) => `CONVERT(0x${Buffer.from(text, 'utf8').toString('hex')} USING utf8mb4)`;
const rows = clients.map(
  (c) =>
    `('${c.id}', '${c.type}', ${value(c.name)}, ${value(c.markdown)}, true, ${c.sortOrder}, CURRENT_TIMESTAMP(3))`,
);
await writeFile(
  path,
  ddl +
    '\n\n-- Initial client guide data (generated by scripts/generate-developer-guides-seed.mjs)\nINSERT INTO `developer_client_guides` (`id`,`type`,`name`,`markdown`,`enabled`,`sort_order`,`updated_at`) VALUES\n' +
    rows.join(',\n') +
    ';\n',
);
console.log('Generated initial guides and migration data: ' + fileURLToPath(root));
