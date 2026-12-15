import { open } from 'node:fs/promises';
import { BusinessError } from '../../common/errors/business-error.js';

const formats = [
  {
    extensions: ['zip'],
    mime: 'application/zip',
    aliases: ['application/x-zip-compressed'],
    magic: '504b0304',
  },
  {
    extensions: ['7z'],
    mime: 'application/x-7z-compressed',
    aliases: ['application/x-7z'],
    magic: '377abcaf271c',
  },
  {
    extensions: ['rar'],
    mime: 'application/vnd.rar',
    aliases: ['application/x-rar', 'application/x-rar-compressed', 'application/rar'],
    magic: '526172211a07',
  },
  {
    extensions: ['tar.gz', 'tgz'],
    mime: 'application/gzip',
    aliases: ['application/x-gzip', 'application/x-compressed-tar', 'application/x-tar'],
    magic: '1f8b08',
  },
];

export function prototypeArchive(name: string) {
  return formats.find(({ extensions }) =>
    extensions.some((ext) => name.toLowerCase().endsWith('.' + ext)),
  );
}

export function archiveExtension(mime: string) {
  return formats.find((format) => format.mime === mime)?.extensions[0];
}

export async function validatePrototypeArchive(path: string, name: string, declared: string) {
  const format = prototypeArchive(name);
  if (!format)
    throw new BusinessError(
      400,
      'INVALID_FILE_TYPE',
      '交互稿支持 HTML、ZIP、7z、RAR、tar.gz 和 tgz 文件。',
    );
  const handle = await open(path, 'r');
  try {
    const bytes = Buffer.alloc(8);
    await handle.read(bytes, 0, bytes.length, 0);
    if (
      ![format.mime, ...format.aliases, 'application/octet-stream'].includes(declared) ||
      !bytes.toString('hex').startsWith(format.magic)
    )
      throw new BusinessError(
        400,
        'INVALID_FILE_TYPE',
        '压缩包格式与扩展名不符或文件已损坏，请重新打包。',
      );
    return format.mime;
  } finally {
    await handle.close();
  }
}
