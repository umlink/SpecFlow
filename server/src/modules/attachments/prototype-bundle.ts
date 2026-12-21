import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { crc32, createGunzip } from 'node:zlib';
import { createReadStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { Transform, pipeline } from 'node:stream';
import { ArchiveSession, EncryptedArchiveError } from 'streamarchive';
import { openPromise, type Entry } from 'yauzl';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { RESOURCE_FILE_BYTES } from './attachment-limits.js';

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
export const prototypeBundleSchema = z
  .strictObject({
    version: z.literal(1),
    defaultEntry: prototypePath.nullable(),
    files: z
      .array(
        z.strictObject({
          path: prototypePath,
          key: z.string(),
          mimeType: z.string(),
          size: z.number().int().nonnegative().max(RESOURCE_FILE_BYTES.prototype),
          sha256: z.string().length(64),
        }),
      )
      .min(1)
      .max(PROTOTYPE_MAX_FILES),
  })
  .transform((bundle) => ({
    ...bundle,
    defaultEntry: bundle.defaultEntry ?? defaultEntry(bundle.files),
  }));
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
function invalid(message: string): never {
  throw new BusinessError(400, 'INVALID_FILE_TYPE', message);
}

function encrypted(): never {
  invalid('不支持加密压缩包，请取消密码后重新打包。');
}

function zipName(entry: Entry) {
  if (entry.generalPurposeBitFlag & 0x800 || entry.extraFields.some((field) => field.id === 0x7075))
    return entry.fileName;
  // Windows ZIP tools may use the local code page without setting the UTF-8 flag.
  if (isUtf8(entry.fileNameRaw)) return entry.fileNameRaw.toString('utf8');
  try {
    return new TextDecoder('gb18030', { fatal: true }).decode(entry.fileNameRaw);
  } catch {
    // An unflagged ZIP can use CP437. Keep yauzl's decoded name in that case.
    return entry.fileName;
  }
}

async function* zipEntries(path: string, signal: AbortSignal) {
  const archive = await openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    validateEntrySizes: true,
  });
  try {
    for await (const entry of archive.eachEntry()) {
      if (entry.generalPurposeBitFlag & 1) encrypted();
      const name = zipName(entry).replaceAll('\\', '/');
      const directory = name.endsWith('/');
      const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (kind !== 0 && kind !== (directory ? 0x4000 : 0x8000))
        invalid('压缩包不支持链接或特殊文件。');
      yield {
        name,
        directory,
        size: entry.uncompressedSize,
        read: async () => {
          const data = Buffer.alloc(entry.uncompressedSize);
          let offset = 0;
          for await (const chunk of await archive.openReadStreamPromise(entry)) {
            signal.throwIfAborted();
            if (!Buffer.isBuffer(chunk) || offset + chunk.length > data.length)
              invalid('压缩包内文件超出声明大小。');
            data.set(chunk, offset);
            offset += chunk.length;
          }
          if (offset !== data.length) invalid('压缩包内文件大小校验失败：' + name);
          if (crc32(data) !== entry.crc32) invalid('ZIP 文件校验失败，请重新打包。');
          return data;
        },
      };
    }
  } finally {
    archive.close();
  }
}

async function readMember(archive: ArchiveSession, size: number) {
  const data = Buffer.alloc(size);
  let offset = 0;
  for (let chunk = await archive.readChunk(); chunk; chunk = await archive.readChunk()) {
    if (offset + chunk.length > size) invalid('压缩包内文件超出声明大小。');
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data.subarray(0, offset);
}

function gzipArchiveStream(path: string, signal: AbortSignal) {
  const pending: Buffer[] = [];
  let pendingBytes = 0,
    magic: 'pending' | 'valid' | 'invalid' = 'pending',
    total = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > PROTOTYPE_EXPANDED_BYTES + 1024 * 1024)
        return callback(
          new BusinessError(413, 'FILE_TOO_LARGE', '解压后文件合计不能超过 20 MiB。'),
        );
      if (magic === 'pending') {
        pending.push(chunk);
        pendingBytes += chunk.length;
        if (pendingBytes < 262) return callback();
        const first =
          pending.length === 1 && pending[0] ? pending[0] : Buffer.concat(pending, pendingBytes);
        pending.length = 0;
        magic = first.toString('ascii', 257, 262) === 'ustar' ? 'valid' : 'invalid';
        if (magic === 'valid') return callback(null, first);
        // Keep draining only to preserve the gzip-layer size limit before rejecting.
        return callback();
      }
      if (magic === 'valid') return callback(null, chunk);
      return callback();
    },
    flush(callback) {
      if (magic !== 'valid')
        return callback(
          new BusinessError(400, 'INVALID_FILE_TYPE', '请上传 tar.gz 或 tgz 格式的静态包。'),
        );
      callback();
    },
  });
  // Bound the gzip layer including tar headers and padding while streaming it into libarchive.
  pipeline(createReadStream(path, { signal }), createGunzip(), limiter, () => undefined);
  return limiter;
}

async function* archiveEntries(path: string, mime: string, signal: AbortSignal) {
  if (mime === 'application/zip') return yield* zipEntries(path, signal);
  const stream = mime === 'application/gzip' ? gzipArchiveStream(path, signal) : null;
  try {
    const chunks = stream?.[Symbol.asyncIterator]();
    const archive = await ArchiveSession.open(chunks ?? path, { signal });
    try {
      for (let entry = await archive.nextEntry(); entry; entry = await archive.nextEntry()) {
        if (entry.isEncrypted) encrypted();
        if (
          (!entry.isDirectory && !entry.isFile) ||
          entry.isSymlink ||
          entry.hardlinkTarget !== undefined
        )
          invalid('压缩包不支持链接或特殊文件。');
        const size = entry.size ?? (entry.isDirectory ? 0 : -1);
        yield {
          name: entry.path.replaceAll('\\', '/'),
          directory: entry.isDirectory,
          size,
          read: () => readMember(archive, size),
        };
      }
      // TAR may end before the gzip trailer. Drain through the size limiter before
      // ArchiveSession.close() cancels its iterator, so CRC and length still matter.
      if (chunks) {
        while (!(await chunks.next()).done) signal.throwIfAborted();
      }
    } finally {
      await archive.close();
    }
  } finally {
    stream?.destroy();
  }
}

function defaultEntry(files: { path: string; mimeType: string }[]) {
  const pages = files.filter((file) => file.mimeType === 'text/html').map((file) => file.path);
  if (pages.length === 1) return pages[0] ?? null;
  const roots = pages.filter((path) => !path.includes('/'));
  if (roots.includes('index.html')) return 'index.html';
  if (roots.length === 1) return roots[0] ?? null;

  // Multiple root pages must not silently select a nested application's home page.
  const indexes = (roots.length ? roots : pages).filter((path) => /(^|\/)index\.html$/i.test(path));
  if (!indexes.length) return null;
  const depth = Math.min(...indexes.map((path) => path.split('/').length));
  const candidates = indexes.filter((path) => path.split('/').length === depth);
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

function validateText(data: Buffer, mime: string, name: string) {
  if (!textTypes.has(mime)) return;
  if (!isUtf8(data) || data.includes(0)) invalid('请将包内文本保存为 UTF-8 编码：' + name);
  if (mime === 'application/json') {
    try {
      JSON.parse(new TextDecoder().decode(data));
    } catch {
      invalid('包内 JSON 格式无效：' + name);
    }
  }
}

export async function extractPrototypeBundle(
  path: string,
  directory: string,
  signal: AbortSignal,
  mime: string,
) {
  const files: {
    path: string;
    localPath: string;
    mimeType: string;
    size: number;
    sha256: string;
  }[] = [];
  const seen = new Set<string>();
  let count = 0,
    fileCount = 0,
    expanded = 0;
  try {
    for await (const entry of archiveEntries(path, mime, signal)) {
      signal.throwIfAborted();
      if (++count > PROTOTYPE_MAX_FILES * 2) invalid('压缩包内文件和目录合计不能超过 256 项。');
      const relative = entry.name.replace(/^(?:\.\/)+/u, '');
      if (entry.directory && (!relative || relative === '.')) continue;
      const name = entry.directory ? relative.replace(/\/$/u, '') : relative;
      if (!prototypePath.safeParse(name).success || name.includes('�'))
        invalid('压缩包内包含无效路径，请使用相对路径。');
      if (seen.has(name)) invalid('压缩包内路径重复：' + name);
      seen.add(name);
      const { size } = entry;
      if (!Number.isSafeInteger(size) || size < 0 || (entry.directory && size !== 0))
        invalid('压缩包内文件大小无效。');
      if (entry.directory) continue;
      if (++fileCount > PROTOTYPE_MAX_FILES) invalid('压缩包内文件不能超过 128 个。');
      expanded += size;
      if (expanded > PROTOTYPE_EXPANDED_BYTES)
        throw new BusinessError(413, 'FILE_TOO_LARGE', '解压后文件合计不能超过 20 MiB。');
      if (
        /(?:^|\/)(?:__MACOSX\/|\._|(?:\.DS_Store|Thumbs\.db|desktop\.ini|README\.md)$)/iu.test(name)
      )
        continue;
      const mimeType = mimeTypes[extname(name).toLowerCase()];
      if (!mimeType) invalid('压缩包内包含不支持的文件：' + name);
      const data = await entry.read();
      if (data.length !== size) invalid('压缩包内文件大小校验失败：' + name);
      validateText(data, mimeType, name);
      // Keep user-controlled paths exclusively in the manifest.
      const localPath = join(directory, 'asset-' + files.length);
      await writeFile(localPath, data, { flag: 'wx', mode: 0o600, signal });
      files.push({
        path: name,
        localPath,
        mimeType,
        size,
        sha256: createHash('sha256').update(data).digest('hex'),
      });
    }
  } catch (error) {
    if (error instanceof BusinessError || signal.aborted) throw error;
    if (error instanceof EncryptedArchiveError) encrypted();
    if (error instanceof Error && error.cause instanceof BusinessError) throw error.cause;
    if (error instanceof Error && /encrypt|passphrase|password/iu.test(error.message)) encrypted();
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'ERR_BUFFER_TOO_LARGE')
        throw new BusinessError(413, 'FILE_TOO_LARGE', '解压后文件合计不能超过 20 MiB。');
      if (['ENOSPC', 'EACCES', 'EIO'].includes(String(error.code))) throw error;
    }
    invalid('压缩包损坏或压缩方式不受支持，请重新打包。');
  }
  if (!files.some((file) => file.mimeType === 'text/html'))
    invalid('压缩包至少需要一个 HTML 页面。');
  return { files, defaultEntry: defaultEntry(files) };
}
