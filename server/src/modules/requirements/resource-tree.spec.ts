import { describe, expect, it } from 'vitest';
import { normalizedResourceName, validateResourcePosition } from './resource-tree.js';
import { resourceHeadings } from './resource-headings.js';
import { resourceName } from './dto/requirement-resources.dto.js';

describe('requirement resource tree invariants', () => {
  const nodes = [
    { id: 'a', category: 'prd', nodeType: 'folder', parentId: null, normalizedName: 'a' },
    { id: 'b', category: 'prd', nodeType: 'folder', parentId: 'a', normalizedName: 'b' },
    { id: 'c', category: 'prd', nodeType: 'folder', parentId: 'b', normalizedName: 'c' },
  ];
  it('rejects cycles, descendants beyond depth three, and cross-category parents', () => {
    expect(() =>
      validateResourcePosition(nodes, { id: 'a', category: 'prd', name: 'A', parentId: 'c' }),
    ).toThrow();
    expect(() =>
      validateResourcePosition(nodes, { id: 'a', category: 'prd', name: 'A', parentId: 'b' }),
    ).toThrow();
    expect(() =>
      validateResourcePosition(nodes, { category: 'prototype', name: 'X', parentId: 'a' }),
    ).toThrow();
    expect(() =>
      validateResourcePosition(nodes, { category: 'prd', name: 'file', parentId: 'c' }),
    ).not.toThrow();
  });
  it('normalizes same-level names and rejects path names after Unicode normalization', () => {
    expect(normalizedResourceName(' Ａ ')).toBe('a');
    expect(() =>
      validateResourcePosition(nodes, { category: 'prd', name: 'Ａ', parentId: null }),
    ).toThrow();
    expect(resourceName.safeParse('foo／bar').success).toBe(false);
    expect(resourceName.safeParse('．．').success).toBe(false);
  });
  it('assigns deterministic distinct line anchors and excludes fenced pseudo-headings', () => {
    expect(resourceHeadings('# Same\n\n```md\n# Not a heading\n```\n\n# Same')).toEqual([
      { id: 'line-1', title: 'Same', level: 1 },
      { id: 'line-7', title: 'Same', level: 1 },
    ]);
  });
});
