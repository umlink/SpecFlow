import { describe, expect, it } from 'vitest';
import { defectReferenceMarkdown } from './defects.service.js';

describe('defect Markdown references', () => {
  it('collects unique inline attachment references from every content field', () => {
    const first = '00000000-0000-7000-8000-000000000001';
    const second = '00000000-0000-7000-8000-000000000002';
    const markdown = defectReferenceMarkdown({
      descriptionMd: `![截图](aiflow-attachment:${first})`,
      expectedMd: `![同一张截图](aiflow-attachment:${first})`,
      actualMd: `![日志](aiflow-attachment:${second})`,
      reproStepsMd: null,
      environmentMd: null,
    });
    expect(markdown).toBe(`![](aiflow-attachment:${first})\n![](aiflow-attachment:${second})`);
  });
});
