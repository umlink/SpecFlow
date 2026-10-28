import { describe, expect, it } from 'vitest';
import { modelMarkdown } from './ai-input.js';
describe('model Markdown boundary', () => {
  it('removes inline and reference image targets while keeping allowed text', () => {
    const result = modelMarkdown(
      'Allowed ![first](/api/private/content) and ![second][secret].\n\n[secret]: https://private.test/image.png',
    );
    expect(result).toContain('Allowed [图片已省略] and [图片已省略].');
    expect(result).not.toContain('/api/private');
    expect(result).not.toContain('https://private');
  });
  it('removes raw HTML instead of forwarding hidden image URLs or executable markup', () => {
    expect(modelMarkdown('Before <img src="https://private.test/file"> after')).toBe(
      'Before [HTML已省略] after',
    );
  });
  it('preserves literal fenced examples and handles empty descriptions', () => {
    const literal = '```md\n![literal](example)\n```';
    expect(modelMarkdown(literal)).toBe(literal);
    expect(modelMarkdown(null)).toBe('');
  });
});
