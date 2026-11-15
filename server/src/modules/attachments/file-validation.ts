import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { openPromise } from 'yauzl';
import { BusinessError } from '../../common/errors/business-error.js';

import { MAX_FILE_BYTES } from './attachment-limits.js';
export { MAX_FILE_BYTES } from './attachment-limits.js';
export const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const types: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  log: 'text/plain',
  json: 'application/json',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  xml: 'application/xml',
  rtf: 'application/rtf',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};
const textExtensions = new Set(['txt', 'md', 'csv', 'tsv', 'log', 'json', 'yaml', 'yml', 'xml']);
const aliases: Record<string, string[]> = {
  zip: ['application/x-zip-compressed'],
  rar: ['application/x-rar-compressed'],
  gz: ['application/x-gzip'],
  wav: ['audio/x-wav', 'audio/vnd.wave'],
  m4a: ['audio/x-m4a'],
  ogg: ['application/ogg'],
  yaml: ['text/yaml', 'text/x-yaml', 'application/x-yaml'],
  yml: ['text/yaml', 'text/x-yaml', 'application/x-yaml'],
  xml: ['text/xml'],
  rtf: ['text/rtf'],
};
async function boundedArchive(path: string, signal: AbortSignal, deadline: number) {
  const archive = await openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    validateEntrySizes: true,
  });
  let count = 0,
    expanded = 0;
  try {
    for await (const entry of archive.eachEntry()) {
      budget(signal, deadline);
      expanded += entry.uncompressedSize;
      if (
        ++count > 4096 ||
        expanded > 200 * 1024 * 1024 ||
        /(?:^|[\\/])\.\.(?:[\\/]|$)|^[\\/]|^[a-z]:/i.test(entry.fileName)
      )
        return invalid();
    }
  } finally {
    archive.close();
  }
}
function invalid(): never {
  throw new BusinessError(400, 'INVALID_FILE_TYPE');
}
async function bytes(file: FileHandle, start: number, size: number) {
  if (start < 0 || size < 0 || size > 256 * 1024) return invalid();
  const buffer = Buffer.alloc(size);
  const result = await file.read(buffer, 0, size, start);
  if (result.bytesRead !== size) return invalid();
  return buffer;
}
function budget(signal: AbortSignal, deadline: number) {
  signal.throwIfAborted();
  if (Date.now() > deadline) throw new BusinessError(408, 'FILE_VALIDATION_TIMEOUT');
}

function imageSize(width: number, height: number) {
  if (!width || !height || width > 16384 || height > 16384 || width * height > 40_000_000)
    throw new BusinessError(
      400,
      'IMAGE_DIMENSIONS_EXCEEDED',
      'Image dimensions exceed the 16384-side / 40-million-pixel budget.',
    );
}

async function imageDimensions(
  file: FileHandle,
  head: Buffer,
  mime: string,
  size: number,
  signal: AbortSignal,
  deadline: number,
) {
  if (mime === 'image/png') {
    if (
      head.length < 24 ||
      head.readUInt32BE(8) !== 13 ||
      head.toString('ascii', 12, 16) !== 'IHDR'
    )
      return invalid();
    imageSize(head.readUInt32BE(16), head.readUInt32BE(20));
    return;
  }
  if (mime === 'image/gif') {
    if (head.length < 10) return invalid();
    imageSize(head.readUInt16LE(6), head.readUInt16LE(8));
    return;
  }
  if (mime === 'image/jpeg') {
    let position = 2;
    for (let scanned = 0; scanned < 4096 && position + 4 <= size; scanned++) {
      budget(signal, deadline);
      const marker = await bytes(file, position, 2);
      if (marker[0] !== 255) return invalid();
      const type = marker[1];
      if (type === undefined) return invalid();
      if (type === 255) {
        position++;
        continue;
      }
      if (type === 0 || type === 0xda || type === 0xd9) return invalid();
      if (type === 0x01 || (type >= 0xd0 && type <= 0xd8)) {
        position += 2;
        continue;
      }
      const length = (await bytes(file, position + 2, 2)).readUInt16BE();
      if (length < 2 || position + 2 + length > size) return invalid();
      if (type >= 0xc0 && type <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(type)) {
        if (length < 8) return invalid();
        const frame = await bytes(file, position + 4, 5);
        imageSize(frame.readUInt16BE(3), frame.readUInt16BE(1));
        return;
      }
      position += 2 + length;
    }
    return invalid();
  }
  if (mime === 'image/webp') {
    let position = 12;
    for (let scanned = 0; scanned < 4096 && position + 8 <= size; scanned++) {
      budget(signal, deadline);
      const chunk = await bytes(file, position, 8),
        length = chunk.readUInt32LE(4),
        kind = chunk.toString('ascii', 0, 4);
      if (position + 8 + length > size) return invalid();
      if (kind === 'VP8X') {
        if (length < 10) return invalid();
        const data = await bytes(file, position + 8, 10);
        imageSize(data.readUIntLE(4, 3) + 1, data.readUIntLE(7, 3) + 1);
        return;
      }
      if (kind === 'VP8 ') {
        if (length < 10) return invalid();
        const data = await bytes(file, position + 8, 10);
        if (data.subarray(3, 6).toString('hex') !== '9d012a') return invalid();
        imageSize(data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff);
        return;
      }
      if (kind === 'VP8L') {
        if (length < 5) return invalid();
        const data = await bytes(file, position + 8, 5);
        if (data[0] !== 0x2f) return invalid();
        const packed = data.readUInt32LE(1);
        if (packed >>> 29 !== 0) return invalid();
        imageSize((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
        return;
      }
      position += 8 + length + (length % 2);
    }
    return invalid();
  }
}

async function officeZip(path: string, ext: string, signal: AbortSignal, deadline: number) {
  const main =
    ext === 'docx'
      ? 'word/document.xml'
      : ext === 'xlsx'
        ? 'xl/workbook.xml'
        : 'ppt/presentation.xml';
  const kind =
    ext === 'docx'
      ? 'wordprocessingml.document'
      : ext === 'xlsx'
        ? 'spreadsheetml.sheet'
        : 'presentationml.presentation';
  const archive = await openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    validateEntrySizes: true,
  });
  let entries = 0,
    uncompressed = 0,
    foundMain = false,
    foundTypes = false;
  const names = new Set<string>();
  try {
    for await (const entry of archive.eachEntry()) {
      budget(signal, deadline);
      uncompressed += entry.uncompressedSize;
      if (
        ++entries > 4096 ||
        uncompressed > 80 * 1024 * 1024 ||
        (entry.generalPurposeBitFlag & 1) !== 0 ||
        names.has(entry.fileName)
      )
        return invalid();
      names.add(entry.fileName);
      if (/vbaProject|\.exe$|\.js$|\.html?$|\.svg$/iu.test(entry.fileName)) return invalid();
      if (entry.fileName === main && entry.uncompressedSize > 0) foundMain = true;
      if (entry.fileName !== '[Content_Types].xml') continue;
      if (entry.uncompressedSize > 256 * 1024) return invalid();
      const content = await archive.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of content) {
        budget(signal, deadline);
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > 256 * 1024) {
          content.destroy();
          return invalid();
        }
        chunks.push(chunk);
      }
      const xml = Buffer.concat(chunks).toString('utf8');
      if (/<!DOCTYPE|<!ENTITY|macroEnabled/iu.test(xml)) return invalid();
      // Only inspect bounded package metadata; never extract or inflate the document body.
      foundTypes =
        xml.includes('application/vnd.openxmlformats-officedocument.' + kind + '.main+xml') &&
        xml.includes('/' + main);
    }
    if (!foundMain || !foundTypes) return invalid();
  } finally {
    archive.close();
  }
}

async function oldOffice(
  file: FileHandle,
  size: number,
  ext: string,
  signal: AbortSignal,
  deadline: number,
) {
  const header = await bytes(file, 0, 512);
  if (
    header.subarray(0, 8).toString('hex') !== 'd0cf11e0a1b11ae1' ||
    header.readUInt16LE(28) !== 0xfffe
  )
    return invalid();
  const sectorSize = 2 ** header.readUInt16LE(30);
  const version = header.readUInt16LE(26);
  if (
    !((version === 3 && sectorSize === 512) || (version === 4 && sectorSize === 4096)) ||
    size % sectorSize !== 0
  )
    return invalid();
  const sectors = size / sectorSize - 1;
  const sector = async (id: number) => {
    budget(signal, deadline);
    if (id >= sectors) return invalid();
    return bytes(file, (id + 1) * sectorSize, sectorSize);
  };
  const fatCount = header.readUInt32LE(44);
  const difatCount = header.readUInt32LE(72);
  if (!fatCount || fatCount > 512 || difatCount > 32) return invalid();
  const fatIds: number[] = [];
  for (let i = 0; i < 109; i++) {
    const id = header.readUInt32LE(76 + i * 4);
    if (id !== 0xffffffff) fatIds.push(id);
  }
  let difat = header.readUInt32LE(68);
  const seenDifat = new Set<number>();
  for (let i = 0; i < difatCount; i++) {
    if (seenDifat.has(difat)) return invalid();
    seenDifat.add(difat);
    const data = await sector(difat);
    for (let p = 0; p < sectorSize - 4; p += 4) {
      const id = data.readUInt32LE(p);
      if (id !== 0xffffffff) fatIds.push(id);
    }
    difat = data.readUInt32LE(sectorSize - 4);
  }
  if (
    fatIds.length !== fatCount ||
    new Set(fatIds).size !== fatIds.length ||
    fatCount * sectorSize > 256 * 1024
  )
    return invalid();
  const fat = Buffer.concat(await Promise.all(fatIds.map(sector)));
  const next = (id: number) => (id * 4 + 4 <= fat.length ? fat.readUInt32LE(id * 4) : invalid());
  let directory = header.readUInt32LE(48),
    count = 0;
  let main: { start: number; size: number } | undefined,
    root: { start: number; size: number } | undefined;
  const seen = new Set<number>();
  const expected =
    ext === 'doc'
      ? ['WordDocument']
      : ext === 'xls'
        ? ['Workbook', 'Book']
        : ['PowerPoint Document'];
  while (directory !== 0xfffffffe) {
    if (seen.has(directory) || ++count > 1024) return invalid();
    seen.add(directory);
    const data = await sector(directory);
    for (let p = 0; p < sectorSize; p += 128) {
      const length = data.readUInt16LE(p + 64);
      if (length < 2 || length > 64 || length % 2) continue;
      const name = data.subarray(p, p + length - 2).toString('utf16le');
      const streamSize = Number(data.readBigUInt64LE(p + 120));
      if (!Number.isSafeInteger(streamSize) || streamSize > size) return invalid();
      const stream = { start: data.readUInt32LE(p + 116), size: streamSize };
      if (data[p + 66] === 5) root = stream;
      if (data[p + 66] === 2 && expected.includes(name) && streamSize > 0) main = stream;
    }
    directory = next(directory);
  }
  if (!main || !root) return invalid();
  const chain = (
    start: number,
    length: number,
    advance: (id: number) => number,
    maximum: number,
  ) => {
    const result: number[] = [],
      visited = new Set<number>();
    let id = start;
    while (id !== 0xfffffffe) {
      if (id >= maximum || visited.has(id) || result.length >= length) return invalid();
      visited.add(id);
      result.push(id);
      id = advance(id);
    }
    if (result.length !== length) return invalid();
    return result;
  };
  let prefix: Buffer;
  if (main.size >= 4096) {
    const blocks = chain(main.start, Math.ceil(main.size / sectorSize), next, sectors);
    const first = blocks[0];
    if (first === undefined) return invalid();
    prefix = await sector(first);
  } else {
    if (header.readUInt16LE(32) !== 6) return invalid();
    const miniFatCount = header.readUInt32LE(64);
    if (!miniFatCount || miniFatCount > 32) return invalid();
    const miniFatChain = chain(header.readUInt32LE(60), miniFatCount, next, sectors);
    const miniFat = Buffer.concat(await Promise.all(miniFatChain.map(sector)));
    const miniNext = (id: number) =>
      id * 4 + 4 <= miniFat.length ? miniFat.readUInt32LE(id * 4) : invalid();
    const miniBlocks = chain(
      main.start,
      Math.ceil(main.size / 64),
      miniNext,
      Math.ceil(root.size / 64),
    );
    const rootBlocks = chain(root.start, Math.ceil(root.size / sectorSize), next, sectors);
    const firstMini = miniBlocks[0];
    if (firstMini === undefined) return invalid();
    const rootBlock = rootBlocks[Math.floor((firstMini * 64) / sectorSize)];
    if (rootBlock === undefined) return invalid();
    const data = await sector(rootBlock);
    prefix = data.subarray((firstMini * 64) % sectorSize);
  }
  // Distinguish legacy Office streams from a CFB directory whose name was merely forged.
  if (ext === 'doc' && (prefix.length < 32 || prefix.readUInt16LE(0) !== 0xa5ec)) return invalid();
  if (
    ext === 'xls' &&
    (prefix.length < 8 || ![0x0809, 0x0409, 0x0209, 0x0009].includes(prefix.readUInt16LE(0)))
  )
    return invalid();
  if (ext === 'ppt' && (prefix.length < 8 || prefix.readUInt16LE(2) !== 0x03e8)) return invalid();
}

async function textFile(
  path: string,
  head: Buffer,
  signal: AbortSignal,
  deadline: number,
  allowHtml = false,
) {
  const leading = head
    .toString('utf8')
    .replace(/^\uFEFF/u, '')
    .trimStart();
  if (
    /^(?:#!|<\?php)/iu.test(leading) ||
    (!allowHtml && /^(?:<!doctype\s+html|<html\b|<svg\b|<script\b)/iu.test(leading))
  )
    return invalid();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const stream = createReadStream(path, { signal, highWaterMark: 64 * 1024 });
  try {
    for await (const chunk of stream) {
      budget(signal, deadline);
      if (!Buffer.isBuffer(chunk)) return invalid();
      const text = decoder.decode(chunk, { stream: true });
      if (
        [...text].some((char) => {
          const code = char.charCodeAt(0);
          return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
        })
      )
        return invalid();
    }
    decoder.decode();
  } finally {
    stream.destroy();
  }
}

export async function validateFile(
  path: string,
  name: string,
  declared: string,
  size: number,
  signal: AbortSignal,
): Promise<string> {
  const ext = extname(name).slice(1).toLowerCase();
  const mime = types[ext];
  if (
    !mime ||
    !size ||
    size > MAX_FILE_BYTES ||
    !name ||
    name.length > 255 ||
    [...name].some((char) => char.charCodeAt(0) < 32 || char === '/' || char === '\\')
  )
    return invalid();
  const declaration = declared.split(';')[0]?.trim().toLowerCase();
  if (
    declaration !== mime &&
    declaration !== 'application/octet-stream' &&
    !(textExtensions.has(ext) && declaration === 'text/plain') &&
    !(declaration && aliases[ext]?.includes(declaration))
  )
    return invalid();
  const file = await open(path, 'r');
  const deadline = Date.now() + 5000;
  try {
    budget(signal, deadline);
    const head = await bytes(file, 0, Math.min(size, 8192));
    if (['docx', 'xlsx', 'pptx'].includes(ext)) await officeZip(path, ext, signal, deadline);
    else if (['doc', 'xls', 'ppt'].includes(ext))
      await oldOffice(file, size, ext, signal, deadline);
    else if (ext === 'zip') await boundedArchive(path, signal, deadline);
    else {
      const detected = await fileTypeFromBuffer(head);
      if (textExtensions.has(ext)) {
        if (detected && detected.mime !== mime && !aliases[ext]?.includes(detected.mime))
          return invalid();
        await textFile(path, head, signal, deadline);
        if (ext === 'json') JSON.parse(await file.readFile({ encoding: 'utf8' }));
      } else {
        if (detected?.mime !== mime && !(detected && aliases[ext]?.includes(detected.mime)))
          return invalid();
        if (ext === '7z' && size < 32) return invalid();
        if (ext === 'rar' && size < 14) return invalid();
        if (ext === 'gz' && size < 18) return invalid();
        if (ext === 'tar' && (size < 1024 || size % 512 !== 0)) return invalid();
        const tail = await bytes(file, Math.max(0, size - 1024), Math.min(size, 1024));
        if (ext === 'pdf' && !/%%EOF\s*$/u.test(tail.toString('latin1'))) return invalid();
        if ((ext === 'jpg' || ext === 'jpeg') && !tail.subarray(-2).equals(Buffer.from([255, 217])))
          return invalid();
        if (
          ext === 'png' &&
          (head.length < 24 ||
            !tail.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex')))
        )
          return invalid();
        if (ext === 'gif' && tail[tail.length - 1] !== 0x3b) return invalid();
        if (ext === 'webp' && (head.length < 16 || head.readUInt32LE(4) + 8 !== size))
          return invalid();
        if (IMAGE_MIMES.has(mime)) await imageDimensions(file, head, mime, size, signal, deadline);
      }
    }
    budget(signal, deadline);
    return mime;
  } catch (error) {
    if (error instanceof BusinessError) throw error;
    return invalid();
  } finally {
    await file.close();
  }
}

/** Purpose is selected by the authorized resource route, never by a file MIME claim. */
export async function validateResourceFile(
  path: string,
  name: string,
  declared: string,
  size: number,
  signal: AbortSignal,
  category: 'prd' | 'prototype',
): Promise<string> {
  const limit = category === 'prd' ? 1024 * 1024 : 5 * 1024 * 1024;
  if (size <= 0 || size > limit) throw new BusinessError(413, 'FILE_TOO_LARGE');
  if (category === 'prd') {
    if (extname(name).toLowerCase() !== '.md') return invalid();
    return validateFile(path, name, declared, size, signal);
  }
  if (extname(name).toLowerCase() === '.zip') {
    if (
      !['application/zip', 'application/x-zip-compressed', 'application/octet-stream'].includes(
        declared,
      )
    )
      return invalid();
    const handle = await open(path, 'r');
    try {
      const bytes = Buffer.alloc(4);
      await handle.read(bytes, 0, 4, 0);
      if (bytes.readUInt32LE(0) !== 0x04034b50) return invalid();
    } finally {
      await handle.close();
    }
    return 'application/zip';
  }
  if (
    extname(name).toLowerCase() !== '.html' ||
    !['text/html', 'text/plain', 'application/octet-stream'].includes(declared)
  )
    return invalid();
  await textFile(path, Buffer.alloc(0), signal, Date.now() + 5000, true);
  return 'text/html';
}
