import { describe, expect, it } from 'vitest';
import { inlineAttachmentIds, inlineAttachmentReferences } from './markdown-references.js';

const image = '01900000-0000-7000-8000-000000000001';
const file = '01900000-0000-7000-8000-000000000002';
describe('body resource references', () => {
  it('keeps file links and image references while distinguishing image validation', () => {
    const markdown = `![图片](aiflow-attachment:${image})\n\n[资料][file]\n\n[file]: aiflow-attachment:${file}`;
    const result = inlineAttachmentReferences(markdown);
    expect(result.ids).toEqual([image, file]);
    expect(result.imageIds).toEqual([image]);
  });
  it('ignores unused definitions, external links and code rather than keeping files alive', () => {
    expect(
      inlineAttachmentIds(
        `\`[代码](aiflow-attachment:${file})\`\n\n[unused]: aiflow-attachment:${file}\n\n[外链](https://example.test/file)`,
      ),
    ).toEqual([]);
  });
  it('rejects malformed internal links and deduplicates repeated references', () => {
    expect(() => inlineAttachmentIds('[资料](aiflow-attachment:bad-id)')).toThrow();
    expect(
      inlineAttachmentIds(`[一](aiflow-attachment:${file}) [二](aiflow-attachment:${file})`),
    ).toEqual([file]);
  });
});
