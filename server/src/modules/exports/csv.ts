import { BusinessError } from '../../common/errors/business-error.js';
export const CSV_MAX_BYTES = 5 * 1024 * 1024;
export function csvCell(value: string | number | null): string {
  let cell = value === null ? '' : String(value);
  // Leading whitespace/control characters must not hide a spreadsheet formula.
  let index = 0;
  while (index < cell.length && (cell.charCodeAt(index) <= 32 || /\s/u.test(cell.charAt(index))))
    index++;
  if (/[=+\-@]/u.test(cell.charAt(index)) || ['\t', '\r', '\n'].includes(cell.charAt(0)))
    cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}
export function csvRow(values: (string | number | null)[]): string {
  return values.map(csvCell).join(',') + '\r\n';
}

export async function* csvChunks(
  chunks: AsyncIterable<string>,
  maximumBytes = CSV_MAX_BYTES,
): AsyncGenerator<string> {
  let bytes = 0;
  for await (const chunk of chunks) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > maximumBytes)
      throw new BusinessError(413, 'EXPORT_TOO_LARGE', 'CSV exceeds the size limit.');
    yield chunk;
  }
}
