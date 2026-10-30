import { describe, expect, it } from 'vitest';
import { breakdownPreview } from './breakdown-preview.js';
describe('provisional breakdown decoding', () => {
  it('shows partial assessment and task strings without requiring complete JSON', () => {
    expect(
      breakdownPreview('{"assessment":[{"requirement":"登录边界","explanation":"验证输入'),
    ).toMatchObject({
      assessment: [{ requirement: '登录边界', explanation: '验证输入' }],
      drafts: [],
    });
    expect(
      breakdownPreview(
        '{"assessment":[],"questions":["要澄清什么？"],"drafts":[{"title":"表单校验","descriptionMd":"逐步生成\\n下一行',
      ),
    ).toMatchObject({
      questions: ['要澄清什么？'],
      drafts: [{ title: '表单校验', descriptionMd: '逐步生成\n下一行' }],
    });
  });
  it('ignores source fields and handles split escaped characters without executable interpretation', () => {
    expect(breakdownPreview('{"drafts":[{"title":"\\u4e')).toMatchObject({
      drafts: [{ title: '' }],
    });
    expect(
      breakdownPreview(
        '{"drafts":[{"title":"\\u4e2d","descriptionMd":"<script>text</script>","sourceIds":["private"]}]}',
      ),
    ).toEqual({
      assessment: [],
      questions: [],
      drafts: [{ title: '中', descriptionMd: '<script>text</script>' }],
    });
    expect(breakdownPreview('not JSON')).toBeNull();
    expect(breakdownPreview('{"__proto__":{"polluted":true},"drafts":[]}')).toEqual({
      assessment: [],
      questions: [],
      drafts: [],
    });
  });
  it('bounds output text and never hangs on an incomplete nested value', () => {
    const content = JSON.stringify({
      assessment: Array.from({ length: 40 }, () => ({
        requirement: 'x'.repeat(1000),
        explanation: 'y'.repeat(4000),
      })),
      questions: [],
      drafts: [],
    });
    const preview = breakdownPreview(content);
    expect(JSON.stringify(preview).length).toBeLessThan(70000);
    expect(breakdownPreview('{"drafts":[{"title":')).toMatchObject({ drafts: [{ title: '' }] });
  });
});
