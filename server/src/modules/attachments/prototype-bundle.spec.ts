import { expect, it } from 'vitest';
import { bundleInfo } from './prototype-bundle.js';

it.each([
  { paths: ['admin.html', 'index.html'], expected: 'index.html' },
  { paths: ['a/index.html', 'b/index.html', '原型预览入口.html'], expected: '原型预览入口.html' },
  { paths: ['demo/pages/index.html', 'demo/Index.HTML'], expected: 'demo/Index.HTML' },
  { paths: ['a/index.html', 'b/index.html'], expected: null },
  { paths: ['a.html', 'b.html', 'demo/index.html'], expected: null },
  { paths: ['demo/home.html'], expected: 'demo/home.html' },
])('resolves a stored bundle with no default entry: $paths', ({ paths, expected }) => {
  const files = paths.map((path) => ({
    path,
    key: path,
    mimeType: 'text/html',
    size: 1,
    sha256: '0'.repeat(64),
  }));
  expect(bundleInfo({ version: 1, defaultEntry: null, files })?.defaultEntry).toBe(expected);
});
