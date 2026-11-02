import { expect, it } from 'vitest';
import { guideContext, renderGuideTemplate } from './guide-template';
it('only expands the allowlist once and preserves shell variables and unknown text', () => {
  const context = guideContext('org', 'afp_fixture');
  context.mcpUrl = 'https://example.test/api/mcp';
  context.skillDownloadUrl = 'https://example.test/skill';
  expect(
    renderGuideTemplate('{{mcpUrl}} / {{ tenantId }} / ${AIFLOW_TOKEN} / {{evil}}', context),
  ).toBe('https://example.test/api/mcp / org / ${AIFLOW_TOKEN} / {{evil}}');
  expect(renderGuideTemplate('Bearer {{token}}', context)).toBe('Bearer afp_fixture');
  expect(renderGuideTemplate('Bearer {{token}}', guideContext('org', null))).toBe(
    'Bearer afp_你的令牌',
  );
});
