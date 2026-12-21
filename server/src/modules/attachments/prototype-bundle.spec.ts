import { expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundleInfo, extractPrototypeBundle } from './prototype-bundle.js';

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

it('rejects gzip archives without tar headers and streams an output cap', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'prototype-bundle-test-'));
  try {
    const invalid = join(directory, 'invalid');
    await writeFile(invalid, gzipSync(Buffer.alloc(600, 1)));
    await expect(
      extractPrototypeBundle(invalid, directory, AbortSignal.timeout(5000), 'application/gzip'),
    ).rejects.toMatchObject({ status: 400, response: { code: 'INVALID_FILE_TYPE' } });
    const oversized = join(directory, 'oversized');
    await writeFile(oversized, gzipSync(Buffer.alloc(22 * 1024 * 1024)));
    await expect(
      extractPrototypeBundle(oversized, directory, AbortSignal.timeout(5000), 'application/gzip'),
    ).rejects.toMatchObject({ status: 413, response: { code: 'FILE_TOO_LARGE' } });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function tarPage() {
  const tar = Buffer.alloc(2048);
  tar.write('index.html');
  tar.write('0000644', 100);
  tar.write('00000000001', 124);
  tar.fill(32, 148, 156);
  tar.write('0', 156);
  tar.write('ustar', 257);
  tar.write('00', 263);
  const checksum = tar.subarray(0, 512).reduce((sum, byte) => sum + byte, 0);
  tar.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148);
  tar.write('x', 512);
  return tar;
}

it.each(['complete', 'bad checksum', 'oversized tail'])(
  'checks gzip after the TAR terminator: %s',
  async (kind) => {
    const directory = await mkdtemp(join(tmpdir(), 'prototype-bundle-test-'));
    try {
      const path = join(directory, 'site.tgz');
      const tail = Buffer.alloc(kind === 'oversized tail' ? 22 * 1024 * 1024 : 512 * 1024);
      const data = gzipSync(Buffer.concat([tarPage(), tail]));
      if (kind === 'bad checksum')
        data.writeUInt32LE((data.readUInt32LE(data.length - 8) ^ 1) >>> 0, data.length - 8);
      await writeFile(path, data);
      const result = extractPrototypeBundle(
        path,
        directory,
        AbortSignal.timeout(5000),
        'application/gzip',
      );
      if (kind === 'complete')
        await expect(result).resolves.toMatchObject({ defaultEntry: 'index.html' });
      else
        await expect(result).rejects.toMatchObject({ status: kind === 'bad checksum' ? 400 : 413 });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
