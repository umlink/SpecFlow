import type { guideContext } from './guide-template';
import release from '../../../specflow-release.json';

export function isLegacySpecflowGuide(source: string): boolean {
  return /\{\{\s*(?:mcpUrl|skillScriptDownloadUrl)\s*\}\}|\/api\/mcp|mcp_servers|mcpServers|claude\s+mcp|aiflow-development|aiflow-planning|aiflow\.mjs|SPECFLOW_HOME/i.test(
    source,
  );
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
    '有更新时按下方方式更新原安装位置的完整包，再按宿主要求重新加载 Skills；保留项目的 `.specflow/` 配置和未决记录。',
    '',
    '### 一键接入',
    '',
    '先安装 Node.js 22.20 或更高版本，在项目目录的终端执行以下命令，按提示自行选择 Claude Code、Codex 等目标工具。Windows、macOS 和 Linux 使用同一条命令。',
    '',
    '```bash',
    `npx skills@latest add "${packageUrl}" --skill "*" --copy`,
    '```',
    '',
    '安装工具会自动下载、解压并复制全部技能目录，无需手动解压。默认安装到当前项目；需要所有项目可用时，在命令末尾追加 `--global`。',
    '',
    '终端必须能直接访问下载地址；安装不需要授权 Token，命令中不要填写 Token。',
    '',
    '### 人工接入',
    '',
    `[下载完整 SpecFlow 文档包](${packageUrl})`,
    '',
    '解压后将全部同级 specflow* 目录安装到 Skills 目录：Codex 使用 `~/.codex/skills/`，Claude Code 使用 `~/.claude/skills/`。',
    '',
    '### 登录与使用',
    '',
    '1. 完成任一种安装后，在助手中重新加载 Skills；未显示时重启助手。',
    '2. 在上方创建令牌并点击「复制配置」，将完整 JSON 提供给 **specflow-init** 或 **specflow-login**。平台 origin 与授权 token 一起保存到项目的 `.specflow/config.json`，`.specflow/` 会自动加入 `.gitignore`。',
    '3. 登录后按需要使用下列入口。',
    '',
    '| 入口 | 用途 |',
    '| --- | --- |',
    '| specflow-prd | 创建或更新需求、PRD 与交互稿 |',
    '| specflow-plan | 拆解任务 |',
    '| specflow-test | 生成、更新、执行用例及确认永久删除 |',
    '| specflow-task | 执行本人任务 |',
    '| specflow-review | 按验收标准只读审查任务或需求 |',
    '| specflow-dailyrpt | 自动拆分当天日报工时，或按工作内容和任务编号直接上报 |',
    '| specflow-defect | 修复本人缺陷 |',
    '| specflow-init | 只初始化本地接入 |',
    '| specflow-login | 登录并核对本人身份 |',
    '| specflow | 查看版本、检查更新、查询状态或退出登录 |',
    '',
    '### 日报与工时填报',
    '',
    '使用 `specflow-dailyrpt` 根据当天开发内容自动拆分工时，或直接提供工作内容和时长。任务编号可写在内容前后，无需固定参数。',
    '',
    '```text',
    'specflow-dailyrpt',
    'specflow-dailyrpt 10h',
    'specflow-dailyrpt 修复筛选问题 2h',
    'specflow-dailyrpt FLOW-T-123 完成异常处理 1.5小时',
    '```',
    '',
    '前两种按全天目标填报，默认 8h；后两种按本笔时长填入当前项目，识别到有效任务编号时关联该任务。时长为 0.5～24 小时，且为 0.5 的倍数，同时遵守组织工时规则。',
    '',
    '已有当天记录时，先列出事项和用时供你调整，自动忽略已填任务、缺陷和事项；没有任务编号的工作记为非任务工时。',
    '',
    '配置含授权 Token，优先在助手的隐藏输入中粘贴完整 JSON；也可自行保存到 `.specflow/config.json` 后让助手读取。不要将配置放入任务复制内容、命令参数、日志或 Git。',
  ].join('\n');
}
