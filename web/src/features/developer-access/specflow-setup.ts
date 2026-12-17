import type { guideContext } from './guide-template';
import release from '../../../specflow-release.json';

export function isLegacySpecflowGuide(source: string): boolean {
  return /\{\{\s*(?:mcpUrl|skillScriptDownloadUrl)\s*\}\}|\/api\/mcp|mcp_servers|mcpServers|claude\s+mcp|aiflow-development|aiflow-planning|aiflow\.mjs|SPECFLOW_HOME/i.test(
    source,
  );
}

// Only accept a browser-normalized origin, never a URL supplied by a guide.
export function isSpecflowOrigin(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  return url.origin === origin && (url.protocol === 'http:' || url.protocol === 'https:');
}

/** Keep the displayed and copied configuration identical; credentials never enter tutorials. */
export function specflowConfigJson(origin: string, token: string): string {
  return JSON.stringify({ origin, token }, null, 2);
}

export function specflowSetupMarkdown(context: ReturnType<typeof guideContext>): string {
  const packageUrl = new URL('../specflow.zip', context.skillDownloadUrl).href;
  return [
    `### SpecFlow v${release.version}`,
    '',
    `发布于 ${release.releasedAt}。${release.changes.join(' ')}`,
    '',
    '在助手中输入「specflow version」查看本次加载版本，输入「检查 SpecFlow 更新」与平台版本比较。登录成功后每个会话最多检查一次，发现新版会提示版本和更新方式。',
    '',
    '从 1.x 升级时，安装后移除原安装位置中本包旧的九个独立入口，只保留 specflow 并重新加载。保留项目的 `.specflow/` 配置和未决记录。',
    '',
    '### 一键接入',
    '',
    '先安装 Node.js 22.20 或更高版本，在项目目录的终端执行以下命令，按提示自行选择 Claude Code、Codex 等目标工具。Windows、macOS 和 Linux 使用同一条命令。',
    '',
    '```bash',
    `npx skills@latest add "${packageUrl}" --skill specflow --copy`,
    '```',
    '',
    '安装工具会自动下载、解压并复制 specflow 目录，无需手动解压。默认安装到当前项目；需要所有项目可用时，在命令末尾追加 `--global`。',
    '',
    '终端必须能直接访问下载地址；安装不需要授权 Token，命令中不要填写 Token。',
    '',
    '### 人工接入',
    '',
    `[下载完整 SpecFlow 文档包](${packageUrl})`,
    '',
    '解压后将完整的 specflow 目录安装到 Skills 目录：Codex 使用 `~/.codex/skills/`，Claude Code 使用 `~/.claude/skills/`。',
    '',
    '### 登录与使用',
    '',
    '1. 完成任一种安装后，在助手中重新加载 Skills；未显示时重启助手。',
    '2. 在助手里输入 `$specflow 登录`。使用上方「复制配置」提供完整 JSON，优先用隐藏输入。配置写入已加入 `.gitignore` 的 `.specflow/config.json`。',
    '3. 打开详情页的「AI 助手」，选择目标后粘贴到编码助手，或直接用 `$specflow` 说明目标。编号请换成项目中的实际编号。',
    '',
    '| 你可以这样说 | 执行范围 |',
    '| --- | --- |',
    '| 先分析 FLOW-R-12 的验收缺口 | 只读分析，不修改资料 |',
    '| 拆解 FLOW-R-12 | 先核对已有任务，确认清单后导入 |',
    '| 把 FLOW-R-12 自动开发完 | 补拆必要任务，开发本人任务并验证、复核和回写，最后核对整项需求 |',
    '| 只验证 FLOW-T-23 | 执行检查，不改代码或平台状态 |',
    '| 修复 FLOW-D-7 | 复现和验证后，确认具体报告再回写，人工复测关闭 |',
    '| 审查刚才的改动 | 只读取证，列出交付结论与缺口 |',
    '| 继续上次的开发 | 核对身份、范围、未决请求和基线，从未完成步骤接续 |',
    '',
    '### 日报与工时填报',
    '',
    '使用 `$specflow 填报工时` 根据当天开发内容自动拆分工时，或直接提供工作内容和时长。任务编号可写在内容前后，无需固定参数。',
    '',
    '```text',
    '$specflow 填报工时',
    '$specflow 填报工时 10h',
    '$specflow 填报工时 修复筛选问题 2h',
    '$specflow 填报工时 FLOW-T-123 完成异常处理 1.5小时',
    '```',
    '',
    '前两种按全天目标填报，默认 8h；后两种按本笔时长填入当前项目，识别到有效任务编号时关联该任务。时长为 0.5～24 小时，且为 0.5 的倍数，同时遵守组织工时规则。',
    '',
    '已有当天记录时，先列出事项和用时供你调整，自动忽略已填任务、缺陷和事项；没有任务编号的工作记为非任务工时。',
    '',
    '配置含授权 Token，优先在助手的隐藏输入中粘贴完整 JSON；也可自行保存到 `.specflow/config.json` 后让助手读取。不要将配置放入任务复制内容、命令参数、日志或 Git。',
  ].join('\n');
}
