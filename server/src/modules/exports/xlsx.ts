import { Logger } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BusinessError } from '../../common/errors/business-error.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const EXPORT_MAX_BYTES = 5 * 1024 * 1024;
type Cell = string | number | null;

/** Bound both source cells and the ZIP output, so compression cannot hide unbounded input. */
export async function* xlsxChunks(
  header: string[],
  rows: AsyncIterable<Cell[]>,
  cancelled: () => boolean = () => false,
  maximumBytes = EXPORT_MAX_BYTES,
): AsyncGenerator<Buffer> {
  if (cancelled()) return;
  const directory = await mkdtemp(join(tmpdir(), 'krflow-export-'));
  const path = join(directory, 'export.xlsx');
  let output: ReturnType<typeof createWriteStream> | undefined;
  let closed: Promise<void> | undefined;
  let writeError: Error | undefined;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    if (output && !output.closed) {
      output.destroy();
      await closed;
    }
    try {
      await rm(directory, { recursive: true, force: true, maxRetries: 2 });
    } catch {
      Logger.warn({ event: 'xlsx_temp_cleanup_failed' }, 'ExcelExport');
    }
  };
  try {
    const stream = createWriteStream(path, { flags: 'wx', mode: 0o600 });
    output = stream;
    closed = new Promise<void>((resolve) => {
      stream.once('close', resolve);
    });
    stream.on('error', (error) => {
      writeError = error;
    });
    const checkWrite = () => {
      if (writeError) throw writeError;
    };
    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream,
      useStyles: true,
      useSharedStrings: false,
    });
    const sheet = workbook.addWorksheet('数据', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = header.map((name) => ({ header: name, width: name === 'title' ? 40 : 24 }));
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.commit();
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
    let bytes = Buffer.byteLength(JSON.stringify(header));
    const checkSize = (size: number) => {
      if (size > maximumBytes)
        throw new BusinessError(413, 'EXPORT_TOO_LARGE', 'Excel export exceeds the size limit.');
    };
    checkSize(bytes);
    for await (const values of rows) {
      if (cancelled()) return;
      checkWrite();
      bytes += Buffer.byteLength(JSON.stringify(values));
      checkSize(bytes);
      // Only primitive values are accepted: strings (including formula prefixes) stay text.
      const row = sheet.addRow(values);
      for (const [index, value] of values.entries()) {
        if (typeof value === 'number') row.getCell(index + 1).numFmt = '0.00';
      }
      row.commit();
    }
    if (cancelled()) return;
    checkWrite();
    await workbook.commit();
    await closed;
    checkWrite();
    checkSize(stream.bytesWritten);
    if (cancelled()) return;
    const data = await readFile(path);
    checkSize(data.length);
    await cleanup();
    if (!cancelled()) yield data;
  } finally {
    if (!cleaned) await cleanup();
  }
}
