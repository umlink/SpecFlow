import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateFile, validateResourceFile } from './file-validation.js';

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'krflow-type-tests-'));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});
it('accepts a 20 MiB prototype and rejects one byte over either resource limit', async () => {
  const path = join(directory, 'prototype.html');
  const signal = new AbortController().signal;
  const size = 20 * 1024 * 1024;
  await writeFile(path, Buffer.alloc(size, 0x61));
  await expect(
    validateResourceFile(path, 'prototype.html', 'text/html', size, signal, 'prototype'),
  ).resolves.toBe('text/html');
  await expect(
    validateResourceFile(path, 'prototype.html', 'text/html', size + 1, signal, 'prototype'),
  ).rejects.toMatchObject({ response: { code: 'FILE_TOO_LARGE' } });
  await expect(
    validateResourceFile(path, 'prd.md', 'text/markdown', 1024 * 1024 + 1, signal, 'prd'),
  ).rejects.toMatchObject({ response: { code: 'FILE_TOO_LARGE' } });
});
const images = {
  png: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDN8AAAAASUVORK5CYII=',
    'base64',
  ),
  gif: Buffer.from('R0lGODdhAQABAIEAAP///wAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==', 'base64'),
  webp: Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vz0AAA=', 'base64'),
  jpg: Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
    'base64',
  ),
};
const extraWebps = [
  Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=', 'base64'),
  Buffer.from(
    'UklGRmgAAABXRUJQVlA4WAoAAAAIAAAAAAAAAAAAVlA4IBgAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vz0AABFWElGKgAAAE1NACoAAAAIAAEBDgACAAAADwAAABoAAAAAU3ludGhldGljIHRlc3QAAA==',
    'base64',
  ),
];
it('accepts four real one-pixel formats without decoding the image', async () => {
  for (const [ext, data] of Object.entries(images)) {
    const path = join(directory, 'pixel.' + ext);
    await writeFile(path, data);
    expect(
      await validateFile(
        path,
        'pixel.' + ext,
        'application/octet-stream',
        data.length,
        new AbortController().signal,
      ),
    ).toBe('image/' + (ext === 'jpg' ? 'jpeg' : ext));
  }
});
it('rejects oversized PNG, JPEG, GIF and all WebP header variants', async () => {
  const png = Buffer.from(images.png);
  png.writeUInt32BE(10000, 16);
  png.writeUInt32BE(10000, 20);
  const gif = Buffer.from(images.gif);
  gif.writeUInt16LE(10000, 6);
  gif.writeUInt16LE(10000, 8);
  const jpg = Buffer.from(images.jpg);
  const frame = jpg.indexOf(Buffer.from([255, 192]));
  expect(frame).toBeGreaterThan(0);
  jpg.writeUInt16BE(10000, frame + 5);
  jpg.writeUInt16BE(10000, frame + 7);
  const webp = Buffer.from(images.webp);
  webp.writeUInt16LE(10000, 26);
  webp.writeUInt16LE(10000, 28);
  for (const [ext, data] of [
    ['png', png],
    ['gif', gif],
    ['jpg', jpg],
    ['webp', webp],
  ] as const) {
    const path = join(directory, 'large.' + ext);
    await writeFile(path, data);
    await expect(
      validateFile(
        path,
        'large.' + ext,
        'application/octet-stream',
        data.length,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ response: { code: 'IMAGE_DIMENSIONS_EXCEEDED' } });
  }
});
it('validates WebP lossless and extended canvas dimensions', async () => {
  for (const [index, original] of extraWebps.entries()) {
    const path = join(directory, 'variant-' + index + '.webp');
    await writeFile(path, original);
    expect(
      await validateFile(
        path,
        'pixel.webp',
        'image/webp',
        original.length,
        new AbortController().signal,
      ),
    ).toBe('image/webp');
    const large = Buffer.from(original);
    if (index === 0) large.writeUInt32LE((9999 | (9999 << 14)) >>> 0, 21);
    else {
      large.writeUIntLE(9999, 24, 3);
      large.writeUIntLE(9999, 27, 3);
    }
    await writeFile(path, large);
    await expect(
      validateFile(path, 'large.webp', 'image/webp', large.length, new AbortController().signal),
    ).rejects.toMatchObject({ response: { code: 'IMAGE_DIMENSIONS_EXCEEDED' } });
  }
});

it('accepts structured text, UTF-8 logs, gzip archives and WAV audio with browser MIME aliases', async () => {
  const wav = Buffer.alloc(48);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(40, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(4, 40);
  const examples = [
    {
      name: 'data.json',
      mime: 'application/json',
      canonical: 'application/json',
      data: Buffer.from('{"name":"中文"}'),
    },
    {
      name: 'config.yaml',
      mime: 'text/yaml',
      canonical: 'application/yaml',
      data: Buffer.from('name: 中文\n'),
    },
    {
      name: 'data.xml',
      mime: 'text/xml',
      canonical: 'application/xml',
      data: Buffer.from('<?xml version="1.0"?><root/>'),
    },
    {
      name: 'app.log',
      mime: 'text/plain',
      canonical: 'text/plain',
      data: Buffer.from('2026-11-06 信息\n'),
    },
    {
      name: 'archive.gz',
      mime: 'application/x-gzip',
      canonical: 'application/gzip',
      data: gzipSync(Buffer.from('archive contents')),
    },
    { name: 'audio.wav', mime: 'audio/x-wav', canonical: 'audio/wav', data: wav },
  ];
  for (const example of examples) {
    const path = join(directory, example.name);
    await writeFile(path, example.data);
    expect(
      await validateFile(
        path,
        example.name,
        example.mime,
        example.data.length,
        new AbortController().signal,
      ),
    ).toBe(example.canonical);
  }
});
it('rejects malformed structured text and renamed executables', async () => {
  for (const [name, data] of [
    ['broken.json', Buffer.from('{broken')],
    ['fake.zip', Buffer.from('MZbinary')],
    ['fake.mp4', Buffer.from('not media')],
  ] as const) {
    const path = join(directory, name);
    await writeFile(path, data);
    await expect(
      validateFile(
        path,
        name,
        'application/octet-stream',
        data.length,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ response: { code: 'INVALID_FILE_TYPE' } });
  }
});
