import { expect, it } from 'vitest';
import { guideContext, renderGuideTemplate, renderGuideDocument } from './guide-template';
it('only expands the allowlist once and preserves shell variables and unknown text', () => {
  const context = guideContext('org');
  context.platformUrl = 'https://example.test';
  context.skillDownloadUrl = 'https://example.test/skill';
  expect(
    renderGuideTemplate('{{platformUrl}} / {{ tenantId }} / ${AIFLOW_TOKEN} / {{evil}}', context),
  ).toBe('https://example.test / org / ${AIFLOW_TOKEN} / {{evil}}');
  expect(renderGuideTemplate('Bearer {{token}}', context)).toBe(
    'Bearer 运行 $specflow 登录 通过安全输入提供网页接入配置 JSON，保存到项目 .specflow/config.json',
  );
  expect(renderGuideTemplate('Bearer {{token}}', guideContext('org'))).toBe(
    'Bearer 运行 $specflow 登录 通过安全输入提供网页接入配置 JSON，保存到项目 .specflow/config.json',
  );
});

it('expands rich document text without losing formatting or changing the stored template', () => {
  const source = {
    version: 1 as const,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '{{token}}', marks: [{ type: 'bold' }] }],
        },
      ],
    },
  };
  const rendered = renderGuideDocument(source, guideContext('org'));
  expect(JSON.stringify(rendered)).not.toContain('afp_');
  expect(JSON.stringify(rendered)).toContain('$specflow 登录');
  expect(JSON.stringify(rendered)).toContain('bold');
  expect(JSON.stringify(source)).toContain('{{token}}');
});
