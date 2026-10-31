import { expect, it } from 'vitest';
import { safeInternalPath } from './paths';

it('keeps deep internal paths, filters and anchors for the login return', () => {
  const path = '/organizations/org/projects/project/requirements/id?tab=prd#section';
  expect(safeInternalPath(path)).toBe(path);
});
it.each([
  'https://example.com',
  '//example.com',
  '/\\example.com',
  '/%2fexample.com',
  '/%5cexample.com',
  '/\nexample.com',
])('rejects ambiguous or external login return paths: %s', (path) => {
  expect(safeInternalPath(path)).toBeNull();
});
