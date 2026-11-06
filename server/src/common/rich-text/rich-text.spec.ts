import { expect, it } from 'vitest';
import {
  richDocumentSchema,
  projectDocuments,
  mergeDocuments,
  resourceMarkdown,
} from './rich-text.js';
const doc = richDocumentSchema.parse({
  version: 1,
  content: {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'hello', marks: [{ type: 'bold' }] }] },
    ],
  },
});
it('derives Markdown exclusively from JSON and preserves untouched rich fields', () => {
  const body = { descriptionMd: 'forged', documents: { descriptionMd: doc } };
  projectDocuments(body);
  expect(body.descriptionMd).toBe('**hello**');
  expect(
    mergeDocuments(body, ['descriptionMd', 'acceptanceCriteriaMd'], { acceptanceCriteriaMd: doc }),
  ).toEqual({ descriptionMd: doc, acceptanceCriteriaMd: doc });
  expect(
    mergeDocuments({ descriptionMd: 'legacy edit' }, ['descriptionMd'], { descriptionMd: doc }),
  ).toEqual({});
});
it('retains image width and merged cells in JSON while projecting readable Markdown', () => {
  const source = {
    version: 1,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'image',
              attrs: {
                src: 'aiflow-attachment:01900000-0000-7000-8000-000000000001',
                width: 480,
                alt: 'image',
              },
            },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  attrs: { colspan: 2, rowspan: 1, colwidth: [120, 240] },
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'wide cell' }] }],
                },
              ],
            },
          ],
        },
      ],
    },
  };
  const rich = richDocumentSchema.parse(source);
  const body = projectDocuments({ documents: { descriptionMd: rich }, descriptionMd: '' });
  expect(body.descriptionMd).toContain('aiflow-attachment:');
  expect(body.descriptionMd).toContain('[aiflow-width=480]');
  expect(body.descriptionMd).toContain('wide cell');
  expect(rich).toEqual(source);
});
it.each([
  { type: 'script', content: [] },
  { type: 'paragraph', attrs: { onclick: 'alert(1)' } },
  {
    type: 'paragraph',
    content: [
      {
        type: 'text',
        text: 'bad',
        marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
      },
    ],
  },
  {
    type: 'paragraph',
    content: [{ type: 'image', attrs: { src: 'https://external.test/x.png' } }],
  },
  {
    type: 'paragraph',
    content: [
      {
        type: 'image',
        attrs: { src: 'aiflow-attachment:01900000-0000-7000-8000-000000000001', width: 99999 },
      },
    ],
  },
])('rejects unsafe or unsupported JSON nodes', (node) => {
  expect(
    richDocumentSchema.safeParse({ version: 1, content: { type: 'doc', content: [node] } }).success,
  ).toBe(false);
});

it('collects JSON image/link references regardless of text formatting and ignores code literals', () => {
  const first = 'aiflow-attachment:01900000-0000-7000-8000-000000000001';
  const second = 'aiflow-attachment:01900000-0000-7000-8000-000000000002';
  const third = 'aiflow-attachment:01900000-0000-7000-8000-000000000003';
  const document = richDocumentSchema.parse({
    version: 1,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'file',
              marks: [{ type: 'underline' }, { type: 'link', attrs: { href: first } }],
            },
            { type: 'image', attrs: { src: second, alt: 'image' } },
          ],
        },
        { type: 'codeBlock', content: [{ type: 'text', text: `![literal](${third})` }] },
      ],
    },
  });
  const references = resourceMarkdown(document, 'outdated Markdown');
  expect(references).toContain(`[](${first})`);
  expect(references).toContain(`![](${second})`);
  expect(references).not.toContain(third);
});
