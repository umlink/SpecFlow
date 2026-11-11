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
    '下载完整 Skill 文档包，保留全部同级 specflow* 目录。使用宿主原生 HTTP 工具、curl 或 PowerShell 调用开发者 REST，无专用脚本、Node.js 或 MCP 依赖。',
    '',
    `[下载完整 SpecFlow 文档包](${packageUrl}) · [查看 SKILL.md](${context.skillDownloadUrl})`,
    '',
    '将压缩包中的 specflow/、specflow-init/、specflow-login/、specflow-prd/、specflow-plan/、specflow-task/、specflow-defect/ 全部解压到同一个宿主 Skills 目录：Codex 为 ~/.codex/skills/，Claude Code 为 ~/.claude/skills/。共享协议和接口仍放在 specflow/references/；更新时替换对应目录，只保存一个 SKILL.md 会缺少入口或引用说明。',
    '',
    '## 连接当前平台',
    '',
    `平台地址：${context.platformUrl}`,
    '',
    '在项目目录运行 specflow-init 创建或复用 .specflow/，输入授权 Token，保存到 .specflow/accessToken.txt；同时自动将 /.specflow/ 加入项目根 .gitignore。specflow-login 可直接输入新 Token，或复用该文件兑换短期会话并核对本人；平台地址已知时无需再输入。初始化不联网，登录不扫描工程或查询项目业务。',
    '',
    'accessToken.txt 存的是用户授权 PAT，短期开发者 accessToken 仅留在工具会话内，不覆盖该文件。输入和认证均不回显 Token，不将真实值写入可见命令、日志、教程或生成资料；若宿主不能隐藏输入，可自行编辑该文件。宿主需支持本地文件、请求头、JSON、multipart 和响应脱敏，仅能读取网页的工具不足以执行写入。',
    '',
    '## 按场景使用',
    '',
    '- specflow-prd：依次输入需求名、优先级、需求概述、验收标准（可跳过由 AI 分析）、迭代（可跳过），负责人为本人；确认即创建需求，再自动生成并分别确认上传 PRD 和单文件高保真 HTML。交互稿阶段提供当前 UI 截图或风格说明，交互稿只保留界面和交互说明。',
    '- specflow-plan：规划任务，确认增量清单后导入。',
    '- specflow-task / specflow-defect：执行本人任务或修复缺陷，包含验证和确认交付。',
    '- specflow：总入口，也可只读查看状态或退出当前项目登录。宿主支持时使用 $skill-name 或 /skill-name 调用对应独立 Skill。',
    '',
    '导入与完成按具体内容确认；所有写入按 references/protocol.md 保留原参数、稳定幂等键及结果。服务端当前没有请求结果查询接口，资料上传也不支持业务幂等，网络结果未知时不盲目重提。',
  ].join('\n');
}
