import { describe, expect, it } from 'vitest';
import { analysisPreview } from './analysis-preview.js';

describe('provisional answer field decoding', () => {
  it('decodes text without exposing partial JSON, citations, escapes or other fields', () => {
    expect(analysisPreview('{"answerMd":"第一行\\n\\"quote\\"')).toBe('第一行\n"quote"');
    expect(analysisPreview('{"answerMd":"done","citations":[{"sourceId":"secret"}]}')).toBe('done');
    expect(analysisPreview('{"citations":[],"answerMd":"later"}')).toBe('');
    expect(analysisPreview('```json\n{"answerMd":"bad"}')).toBe('');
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
