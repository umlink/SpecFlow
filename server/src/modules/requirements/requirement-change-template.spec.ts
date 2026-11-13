import { describe, expect, it } from 'vitest';
import { richDocumentSchema, projectDocuments } from '../../common/rich-text/rich-text.js';
import { withInitialChangeTable } from './requirement-change-template.js';

describe('initial requirement change table', () => {
  const now = new Date('2026-11-13T01:02:00Z');
  it('prepends the authenticated creator and organization-local time while retaining the body', () => {
    const result = withInitialChangeTable(
      { descriptionMd: '业务内容' },
      '成员|A\nB',
      'Asia/Shanghai',
      now,
    );
    expect(result.descriptionMd).toContain('2026-11-13 09:02');
    expect(result.descriptionMd).toContain('成员\\|A B');
    expect(result.descriptionMd).toContain('v1.0');
    expect(result.descriptionMd).toMatch(/\n\n业务内容$/);
  });
  it('recognizes a real top table and preserves user edits without duplicating it', () => {
    const body = {
      descriptionMd:
        '\n| 时间 | 版本号 | 变更人 | 变更内容说明 |\n| :--- | --- | --- | ---: |\n| 昨天 | 自定义 | 某人 | 手动填写 |\n\n正文',
    };
    expect(withInitialChangeTable(body, '当前用户', 'UTC', now)).toBe(body);
    expect(
      withInitialChangeTable({ descriptionMd: '普通正文中出现 v1.0' }, '成员', 'UTC', now)
        .descriptionMd,
    ).toContain('变更内容说明');
  });
  it('preserves rich document nodes and derives a matching Markdown projection', () => {
    const document = richDocumentSchema.parse({
      version: 1,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '原文' }] }],
      },
    });
    const result = withInitialChangeTable(
      projectDocuments({ descriptionMd: '', documents: { descriptionMd: document } }),
      '成员',
      'UTC',
      now,
    );
    expect(richDocumentSchema.safeParse(result.documents.descriptionMd).success).toBe(true);
    expect(result.documents.descriptionMd.content.content).toContainEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: '原文' }],
    });
    expect(result.descriptionMd).toContain('变更内容说明');
    expect(result.descriptionMd).toContain('原文');
    expect(withInitialChangeTable(result, '其他人', 'UTC', now)).toBe(result);
  });
});
