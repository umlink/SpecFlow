import { describe, expect, it } from 'vitest';
import { analysisPreview } from './analysis-preview.js';

describe('provisional answer field decoding', () => {
  it('decodes text without exposing partial JSON, citations, escapes or other fields', () => {
    expect(analysisPreview('{"answerMd":"第一行\\n\\"quote\\"')).toBe('第一行\n"quote"');
    expect(analysisPreview('{"answerMd":"done","citations":[{"sourceId":"secret"}]}')).toBe('done');
    expect(analysisPreview('{"citations":[],"answerMd":"later"}')).toBe('later');
    expect(analysisPreview('```json\n{"answerMd":"bad"}')).toBe('');
  });
  it('streams a top-level answer after other fields without exposing nested or quoted fields', () => {
    expect(analysisPreview('{"citations":[{"answerMd":"nested"}],"answerMd":"逐步')).toBe('逐步');
    expect(analysisPreview('{"meta":"answerMd: \\"fake\\"", "answerMd":"答案')).toBe('答案');
    expect(analysisPreview('{"citations":[{"answerMd":"nested')).toBe('');
  });
  it('waits for split unicode and escape sequences and bounds the preview', () => {
    expect(analysisPreview('{"answerMd":"hello\\u4e')).toBe('hello');
    expect(analysisPreview('{"answerMd":"hello\\u4e2d')).toBe('hello中');
    expect(analysisPreview('{"answerMd":"hello\\')).toBe('hello');
    expect(analysisPreview('{"answerMd":"\\ud83d')).toBe('');
    expect(analysisPreview('{"answerMd":"\\ud83d\\ude00')).toBe('😀');
    expect(analysisPreview('{"answerMd":"' + 'x'.repeat(100000))).toHaveLength(65536);
  });
});
