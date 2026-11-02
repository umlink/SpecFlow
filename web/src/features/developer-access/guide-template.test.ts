import { expect, it } from 'vitest';
import { renderGuideTemplate } from './guide-template';
it('only expands the allowlist once and preserves shell variables and unknown text', () => {
  const context = {
    mcpUrl: 'https://example.test/api/mcp',
    skillDownloadUrl: 'https://example.test/skill',
    tenantId: 'org',
  };
  expect(
    renderGuideTemplate('{{mcpUrl}} / {{ tenantId }} / ${AIFLOW_TOKEN} / {{evil}}', context),
  ).toBe('https://example.test/api/mcp / org / ${AIFLOW_TOKEN} / {{evil}}');
});
