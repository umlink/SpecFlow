import { describe, expect, it } from 'vitest';
import { defectReferenceMarkdown } from './defects.service.js';

describe('defect Markdown references', () => {
  it('uses the rich problem description as the source of attachment references', () => {
    const first = '00000000-0000-7000-8000-000000000001';
    const second = '00000000-0000-7000-8000-000000000002';
    const markdown = defectReferenceMarkdown({
      descriptionMd: `![旧截图](aiflow-attachment:${second})`,
      documents: {
        descriptionMd: {
          version: 1,
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'image', attrs: { src: `aiflow-attachment:${first}` } }],
              },
            ],
          },
        },
      },
    });
    expect(markdown).toBe(`![](aiflow-attachment:${first})`);
  });
});
