import ExcelJS from 'exceljs';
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
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('数据', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = header.map((name) => ({ header: name, width: name === 'title' ? 40 : 24 }));
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  let bytes = Buffer.byteLength(JSON.stringify(header));
  const checkSize = (size: number) => {
    if (size > maximumBytes)
      throw new BusinessError(413, 'EXPORT_TOO_LARGE', 'Excel export exceeds the size limit.');
  };
  checkSize(bytes);
  for await (const values of rows) {
    if (cancelled()) return;
    bytes += Buffer.byteLength(JSON.stringify(values));
    checkSize(bytes);
    // Only primitive values are accepted: strings (including formula prefixes) stay text.
    const row = sheet.addRow(values);
    for (const [index, value] of values.entries()) {
      if (typeof value === 'number') row.getCell(index + 1).numFmt = '0.00';
    }
  }
  if (cancelled()) return;
  const data = Buffer.from(await workbook.xlsx.writeBuffer());
  checkSize(data.length);
  if (!cancelled()) yield data;
}
