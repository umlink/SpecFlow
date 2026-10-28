import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateFile } from './file-validation.js';

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'krflow-type-tests-'));
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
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
