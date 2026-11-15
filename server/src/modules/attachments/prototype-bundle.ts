import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openPromise } from 'yauzl';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

export const PROTOTYPE_FILE_BYTES = 5 * 1024 * 1024;
export const PROTOTYPE_EXPANDED_BYTES = 20 * 1024 * 1024;
export const PROTOTYPE_MAX_FILES = 128;
export const prototypePath = z
  .string()
  .min(1)
  .max(400)
  .refine(
    (value) =>
      !/[\\?#%:]/u.test(value) &&
      !Array.from(value).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
      !value.startsWith('/') &&
      value.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
    '请使用包内相对文件路径。',
  );
export const prototypeBundleSchema = z.strictObject({
  version: z.literal(1),
  defaultEntry: prototypePath.nullable(),
  files: z
    .array(
      z.strictObject({
        path: prototypePath,
        key: z.string(),
        mimeType: z.string(),
        size: z.number().int().nonnegative().max(PROTOTYPE_FILE_BYTES),
        sha256: z.string().length(64),
      }),
    )
    .min(1)
    .max(PROTOTYPE_MAX_FILES),
});
export type PrototypeBundle = z.infer<typeof prototypeBundleSchema>;
export const prototypeBundleInfo = z.object({
  entries: z.array(prototypePath),
  defaultEntry: prototypePath.nullable(),
});
export function bundleInfo(value: unknown) {
  if (value == null) return null;
  const bundle = prototypeBundleSchema.parse(value);
  return {
    entries: bundle.files.filter((f) => f.mimeType === 'text/html').map((f) => f.path),
    defaultEntry: bundle.defaultEntry,
  };
}
const mimeTypes: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.map': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain',
};
const textTypes = new Set([
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
  'image/svg+xml',
  'text/plain',
]);
function invalid(
  message = 'ZIP 必须包含可预览的静态文件，且路径、格式和展开大小须符合限制。',
): never {
  throw new BusinessError(400, 'INVALID_FILE_TYPE', message);
}
export async function extractPrototypeBundle(
  zipPath: string,
  directory: string,
  signal: AbortSignal,
) {
  const archive = await openPromise(zipPath, {
    lazyEntries: true,
    autoClose: false,
    validateEntrySizes: true,
    strictFileNames: true,
  });
  const files: {
    path: string;
    localPath: string;
    mimeType: string;
    size: number;
    sha256: string;
  }[] = [];
  const seen = new Set<string>();
  let count = 0,
    expanded = 0;
  try {
    for await (const entry of archive.eachEntry()) {
      signal.throwIfAborted();
      if (++count > PROTOTYPE_MAX_FILES * 2) invalid();
      const isDirectory = entry.fileName.endsWith('/');
      const name = isDirectory ? entry.fileName.slice(0, -1) : entry.fileName;
      if (
        !prototypePath.safeParse(name).success ||
        seen.has(name) ||
        entry.generalPurposeBitFlag & 1
      )
        invalid();
      seen.add(name);
      const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (kind !== 0 && kind !== (isDirectory ? 0x4000 : 0x8000)) invalid();
      if (isDirectory) continue;
      const mimeType = mimeTypes[extname(name).toLowerCase()];
      if (
        !mimeType ||
        files.length >= PROTOTYPE_MAX_FILES ||
        entry.uncompressedSize > PROTOTYPE_FILE_BYTES
      )
        invalid();
      expanded += entry.uncompressedSize;
      if (expanded > PROTOTYPE_EXPANDED_BYTES) invalid();
      const localPath = join(directory, 'bundle', name);
      await mkdir(dirname(localPath), { recursive: true });
      let size = 0,
        checksum = 0;
      const hash = createHash('sha256');
      const meter = new Transform({
        transform(chunk: unknown, _encoding, done) {
          if (!Buffer.isBuffer(chunk)) return done(new BusinessError(400, 'INVALID_FILE_TYPE'));
          size += chunk.length;
          if (size > entry.uncompressedSize || size > PROTOTYPE_FILE_BYTES)
            return done(new BusinessError(413, 'FILE_TOO_LARGE'));
          hash.update(chunk);
          checksum = crc32(chunk, checksum);
          done(null, chunk);
        },
      });
      await pipeline(
        await archive.openReadStreamPromise(entry),
        meter,
        createWriteStream(localPath, { flags: 'wx', mode: 0o600 }),
        { signal },
      );
      if (size !== entry.uncompressedSize || checksum !== entry.crc32) invalid();
      if (textTypes.has(mimeType)) {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(localPath));
        if (text.includes('\u0000')) invalid();
        if (mimeType === 'application/json') JSON.parse(text);
      }
      files.push({ path: name, localPath, mimeType, size, sha256: hash.digest('hex') });
    }
    const entries = files.filter((f) => f.mimeType === 'text/html').map((f) => f.path);
    if (!entries.length) invalid('ZIP 至少需要一个 HTML 页面。');
    return { files, defaultEntry: entries.includes('index.html') ? 'index.html' : null };
  } catch (error) {
    if (error instanceof BusinessError || signal.aborted) throw error;
    invalid();
  } finally {
    archive.close();
  }
}
