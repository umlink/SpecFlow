import { describe, expect, it } from 'vitest';
import { requirementQuery } from './dto/requirements.dto.js';

describe('requirement search query', () => {
  it('normalizes search and retains cursor pagination', () => {
    expect(
      requirementQuery.parse({ q: '  FLOW-R-1  ', limit: '10', cursor: 'next-page' }),
    ).toMatchObject({ q: 'FLOW-R-1', limit: 10, cursor: 'next-page' });
    expect(requirementQuery.parse({ limit: '10' }).q).toBeUndefined();
  });
  it('rejects oversized keywords and unknown query fields', () => {
    expect(requirementQuery.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
    expect(requirementQuery.safeParse({ q: '搜索', arbitrary: true }).success).toBe(false);
  });
});
