import type { guideContext } from './guide-template';
export function isLegacyMcpGuide(source: string): boolean {
  return /\{\{\s*mcpUrl\s*\}\}|\/api\/mcp|mcp_servers|mcpServers|claude\s+mcp|aiflow-development|aiflow-planning/i.test(
    source,
  );
}
export function specflowSetupMarkdown(context: ReturnType<typeof guideContext>): string {
  return [
    '## 安装 SpecFlow',
    '',
    '当前只提供 SpecFlow REST Skill，MCP 服务已禁用。Skill 正文和 Node.js 脚本必须一起安装；不需要额外 npm 依赖或全局 CLI。',
    '',
    `[下载 SKILL.md](${context.skillDownloadUrl}) · [下载 aiflow.mjs](${context.skillScriptDownloadUrl})`,
    '',
    'Codex 保存到 `~/.codex/skills/specflow/`；Claude Code 保存到 `~/.claude/skills/specflow/`，脚本放在该目录的 `scripts/aiflow.mjs`。',
    '',
    '### macOS / Linux（Codex 示例）',
    '',
    '```sh',
    'mkdir -p ~/.codex/skills/specflow/scripts',
    `curl --fail --show-error --location "${context.skillDownloadUrl}" --output ~/.codex/skills/specflow/SKILL.md`,
    `curl --fail --show-error --location "${context.skillScriptDownloadUrl}" --output ~/.codex/skills/specflow/scripts/aiflow.mjs`,
    `node ~/.codex/skills/specflow/scripts/aiflow.mjs login --url "${context.platformUrl}"`,
    '```',
    '',
    '### Windows PowerShell（Codex 示例）',
    '',
    '```powershell',
    '$specflowPath = Join-Path $env:USERPROFILE ".codex/skills/specflow"',
    'New-Item -ItemType Directory -Force -Path "$specflowPath/scripts" | Out-Null',
    `Invoke-WebRequest -Uri "${context.skillDownloadUrl}" -OutFile "$specflowPath/SKILL.md"`,
    `Invoke-WebRequest -Uri "${context.skillScriptDownloadUrl}" -OutFile "$specflowPath/scripts/aiflow.mjs"`,
    `node "$specflowPath/scripts/aiflow.mjs" login --url "${context.platformUrl}"`,
    '```',
    '',
    '在自己的终端按提示隐藏输入 PAT，不把令牌写进命令、聊天或仓库。Claude Code 将示例路径中的 `.codex` 替换为 `.claude`。安装后重新加载 Skill，再使用 `specFlow-init` 核对组织和项目。',
  ].join('\n');
}
