import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { xlsxChunks } from './xlsx.js';

async function collect(chunks: AsyncIterable<Buffer>) {
  const result: Buffer[] = [];
  for await (const chunk of chunks) result.push(chunk);
  return result;
}

async function readWorkbook(rows: (string | number | null)[][]) {
  async function* source() {
    for (const row of rows) yield await Promise.resolve(row);
  }
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.read(Readable.from(xlsxChunks(['title', 'hours', 'id'], source())));
  const sheet = workbook.getWorksheet(1);
  if (!sheet) throw new Error('Missing worksheet');
  return sheet;
}

describe('Excel export', () => {
  it('round-trips Chinese, newlines, formula prefixes, exact IDs and numeric hours', async () => {
    const values = ['=SUM(1,2)', ' +1', '-1', '@danger', '\t=1+1', '中文,"备注\n下一行'];
    const sheet = await readWorkbook(values.map((value) => [value, 1.5, '001234567890123456789']));
    expect(sheet.rowCount).toBe(values.length + 1);
    expect(sheet.views?.[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    expect(sheet.getRow(1).font?.bold).toBe(true);
    expect(sheet.autoFilter).toBe('A1:C1');
    for (const [index, value] of values.entries()) {
      const cell = sheet.getCell(index + 2, 1);
      expect(cell.value).toBe(value);
      expect(cell.type).toBe(ExcelJS.ValueType.String);
      expect(sheet.getCell(index + 2, 2).value).toBe(1.5);
      expect(sheet.getCell(index + 2, 2).numFmt).toBe('0.00');
      expect(sheet.getCell(index + 2, 3).value).toBe('001234567890123456789');
    }
  });

  it('creates a valid empty workbook with the header', async () => {
    const sheet = await readWorkbook([]);
    expect(sheet.rowCount).toBe(1);
    expect(sheet.getCell('A1').value).toBe('title');
  });

  it('rejects compressed files exceeding the output cap', async () => {
    async function* rows() {
      yield await Promise.resolve(['small']);
    }
    await expect(collect(xlsxChunks(['title'], rows(), () => false, 100))).rejects.toMatchObject({
      status: 413,
    });
  });

  it('does not serialize an abandoned workbook', async () => {
    async function* rows() {
      yield await Promise.resolve(['unused']);
    }
    expect(await collect(xlsxChunks(['title'], rows(), () => true))).toEqual([]);
  });
});
