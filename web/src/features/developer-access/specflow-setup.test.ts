import { expect, it } from 'vitest';
import {
  isSpecflowOrigin,
  isLegacySpecflowGuide,
  specflowSetupMarkdown,
  specflowConfigJson,
} from './specflow-setup';
import { guideContext, renderGuideTemplate } from './guide-template';
import release from '../../../specflow-release.json';

it.each([
  ['https://example.test:8443', true],
  ['http://localhost:3000', true],
  ['http://127.0.0.1', true],
  ['http://[::1]:8080', true],
  ['http://specflow.example.test:8080', true],
  ['http://10.0.0.1', true],
  ['http://203.0.113.1:9000', true],
  ['http://[2001:db8::1]:8080', true],
  ['http://user:pass@example.test', false],
  ['http://example.test/api', false],
  ['http://example.test?redirect=other', false],
  ['http://example.test#fragment', false],
  ['ftp://example.test', false],
  ['file://', false],
  ['https://user@example.test', false],
  ['https://example.test/path', false],
  ['null', false],
])('checks Skill origin %s', (origin, allowed) => {
  expect(isSpecflowOrigin(origin)).toBe(allowed);
});

it('serializes the platform and PAT together as a directly copyable JSON object', () => {
  const token = 'synthetic-"quoted"-token';
  const raw: unknown = JSON.parse(specflowConfigJson('https://example.test:8443', token));
  expect(raw).toEqual({ origin: 'https://example.test:8443', token });
});

it('offers the complete document package without runtime scripts or embedded credentials', () => {
  const context = guideContext('org');
  context.skillDownloadUrl = 'https://example.test/skills/specflow/SKILL.md';
  const text = specflowSetupMarkdown(context);
  expect(text).toContain(`SpecFlow v${release.version}`);
  expect(text).toContain(release.releasedAt);
  expect(text).toContain('specflow version');
  expect(text).toContain('每个会话最多检查一次');
  expect(text).toContain('https://example.test/skills/specflow.zip');
  expect(text).toContain('$specflow 登录');
  expect(text).toContain('$specflow 填报工时');
  expect(text).not.toMatch(/specflow-(init|login|task|prd|test|review|plan|defect|dailyrpt)\b/);
  expect(text).toContain('.specflow/config.json');
  expect(text).toContain('.gitignore');
  expect(text).toContain('### 人工接入');
  expect(text).toContain('~/.claude/skills/');
  expect(text).not.toContain('aiflow.mjs');
  expect(text).not.toContain('node ');
  expect(text).not.toContain('afp_private_fixture');
  expect(text).not.toContain('/api/mcp');
});

it('offers all skills through the current platform ZIP while leaving agent selection to the user', () => {
  const context = guideContext('org');
  context.skillDownloadUrl = 'https://example.test/skills/specflow/SKILL.md';
  const text = specflowSetupMarkdown(context);
  const command = text.split('\n').find((line) => line.startsWith('npx '));
  expect(command).toBe(
    'npx skills@latest add "https://example.test/skills/specflow.zip" --skill specflow --copy',
  );
  expect(command).not.toMatch(/--agent|--all|--yes|--global|--token/);
  expect(text).toContain('默认安装到当前项目');
  expect(text).toContain('Node.js 22.20');
});

it('suppresses old script and MCP guides while allowing current HTTP instructions', () => {
  for (const text of [
    '{{mcpUrl}}',
    'https://example.test/api/mcp',
    '[mcp_servers.aiflow]',
    'claude mcp add-json',
    'aiflow-planning',
    '{{ skillScriptDownloadUrl }}',
    'node ~/.codex/skills/specflow/scripts/aiflow.mjs login',
    JSON.stringify({ text: '下载 aiflow.mjs' }),
  ])
    expect(isLegacySpecflowGuide(text)).toBe(true);
  expect(isLegacySpecflowGuide('MCP 已禁用，安装完整文档包后通过 HTTP 接入')).toBe(false);
});

it('does not resolve historical script or credential variables to usable secrets or deleted downloads', () => {
  const text = renderGuideTemplate('{{skillScriptDownloadUrl}} / {{token}}', guideContext('org'));
  expect(text).not.toContain('afp_private_fixture');
  expect(text).not.toContain('/scripts/');
  expect(text).toContain('已停用');
});
