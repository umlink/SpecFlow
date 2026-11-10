import { expect, it } from 'vitest';
import { isLegacyMcpGuide, specflowSetupMarkdown } from './specflow-setup';
import { guideContext } from './guide-template';
it('installs both SpecFlow files and never embeds the current PAT in shell commands', () => {
  const text = specflowSetupMarkdown(guideContext('org', 'afp_private_fixture'));
  expect(text).toContain('/skills/specflow/SKILL.md');
  expect(text).toContain('/skills/specflow/scripts/aiflow.mjs');
  expect(text).toContain('login --url');
  expect(text).not.toContain('afp_private_fixture');
  expect(text).not.toContain('/api/mcp');
  expect(text).not.toContain('aiflow-development');
});
it('identifies legacy MCP instructions without blocking REST guides that mention the disabled service', () => {
  for (const text of [
    '{{mcpUrl}}',
    'https://example.test/api/mcp',
    '[mcp_servers.aiflow]',
    'claude mcp add-json',
    'aiflow-planning',
  ])
    expect(isLegacyMcpGuide(text)).toBe(true);
  expect(isLegacyMcpGuide('MCP 已禁用，请通过 SpecFlow REST 登录')).toBe(false);
  expect(guideContext('org', null).mcpUrl).toBe('MCP 已禁用，请使用 SpecFlow REST');
});
