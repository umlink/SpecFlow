import type { guideContext } from './guide-template';

export function isLegacySpecflowGuide(source: string): boolean {
  return /\{\{\s*(?:mcpUrl|skillScriptDownloadUrl)\s*\}\}|\/api\/mcp|mcp_servers|mcpServers|claude\s+mcp|aiflow-development|aiflow-planning|aiflow\.mjs|SPECFLOW_HOME/i.test(
    source,
  );
}

export function specflowSetupMarkdown(context: ReturnType<typeof guideContext>): string {
  const packageUrl = new URL('../specflow.zip', context.skillDownloadUrl).href;
  return [
    `[下载完整 SpecFlow 文档包](${packageUrl})`,
    '',
    '1. 解压后将全部同级 specflow* 目录安装到 Skills 目录：Codex 使用 `~/.codex/skills/`，Claude Code 使用 `~/.claude/skills/`。',
    `2. 在助手中执行 **specflow-login**，提供平台地址 **${context.platformUrl}** 和上方 Token。Token 保存在项目的 \`.specflow/accessToken.txt\`，\`.specflow/\` 会加入 \`.gitignore\`。`,
    '3. 登录后按需要使用下列入口。',
    '',
    '| 入口 | 用途 |',
    '| --- | --- |',
    '| specflow-prd | 创建需求、PRD 与交互稿 |',
    '| specflow-plan | 拆解任务 |',
    '| specflow-task | 执行本人任务 |',
    '| specflow-defect | 修复本人缺陷 |',
    '| specflow-init | 只初始化本地接入 |',
    '| specflow | 查询状态或退出登录 |',
    '',
    'Token 仅在本机隐藏输入，不发送到聊天消息。',
  ].join('\n');
}
