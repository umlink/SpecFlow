import type { guideContext } from './guide-template';

export function isLegacySpecflowGuide(source: string): boolean {
  return /\{\{\s*(?:mcpUrl|skillScriptDownloadUrl)\s*\}\}|\/api\/mcp|mcp_servers|mcpServers|claude\s+mcp|aiflow-development|aiflow-planning|aiflow\.mjs|SPECFLOW_HOME/i.test(
    source,
  );
}

export function specflowSetupMarkdown(context: ReturnType<typeof guideContext>): string {
  const packageUrl = new URL('../specflow.zip', context.skillDownloadUrl).href;
  return [
    '## 安装 SpecFlow',
    '',
    '下载完整 Skill 文档包，保留 SKILL.md 和 references/。使用宿主原生 HTTP 工具、curl 或 PowerShell 调用开发者 REST，无专用脚本、Node.js 或 MCP 依赖。',
    '',
    `[下载完整 SpecFlow 文档包](${packageUrl}) · [查看 SKILL.md](${context.skillDownloadUrl})`,
    '',
    '将压缩包中的 specflow/ 文件夹解压到宿主 Skills 目录：Codex 为 ~/.codex/skills/，Claude Code 为 ~/.claude/skills/。更新时替换旧 specflow/ 目录，避免遗留已停用的脚本；只保存 SKILL.md 会缺少接口与协议说明。',
    '',
    '## 连接当前平台',
    '',
    `平台地址：${context.platformUrl}`,
    '',
    '重新加载 Skill 后使用 specFlow-login / specFlow-init。由宿主安全凭据输入或用户私有终端配置 PAT，按照 references/api/exchange-token.md 兑换开发者 accessToken，再核对本人、组织与项目。令牌不发送到聊天，也不写入可见命令、仓库或业务参数文件。',
    '',
    '宿主需要支持请求头、JSON、multipart 和安全凭据注入；仅能读取网页的工具不足以执行写入。无安全凭据能力时由用户在自己的私有 HTTP 客户端操作，不声称已登录。',
    '',
    '导入与完成按具体内容确认；所有写入按 references/protocol.md 保留原参数、稳定幂等键及结果。服务端当前没有请求结果查询接口，资料上传也不支持业务幂等，网络结果未知时不盲目重提。',
  ].join('\n');
}
