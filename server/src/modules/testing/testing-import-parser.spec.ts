import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { xlsxChunks } from '../exports/xlsx.js';
import { xmindFile } from '../exports/xmind.js';
import { importExcelHeaders, parseExcelCases, parseXmindCases } from './testing-import-parser.js';

async function excel(rows: string[][]) {
  async function* source() {
    for (const row of rows) yield await Promise.resolve(row);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of xlsxChunks([...importExcelHeaders], source())) chunks.push(chunk);
  return Buffer.concat(chunks);
}

describe('test case import parsers', () => {
  it('reads only the uploaded slice of a pooled Excel buffer', async () => {
    const file = await excel([]);
    const pooled = Buffer.concat([Buffer.alloc(32), file, Buffer.alloc(32)]);
    expect(await parseExcelCases(pooled.subarray(32, 32 + file.length))).toEqual([]);
  });
  it('reads cached formula results and reports missing formula results per row', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('cases');
    sheet.addRow([...importExcelHeaders]);
    for (let n = 0; n < 2; n++)
      sheet.addRow([
        '',
        'title',
        '',
        '',
        '',
        '',
        'P2',
        '人工',
        '',
        '',
        '',
        '1. click',
        '1. success',
        '',
        '',
      ]);
    sheet.getCell('B2').value = { formula: '"computed title"', result: 'computed title' };
    sheet.getCell('B3').value = { formula: '"missing result"' };
    const rows = await parseExcelCases(Buffer.from(await book.xlsx.writeBuffer()));
    expect(rows[0]?.title).toBe('computed title');
    expect(rows[1]?.error).toContain('B3');
  });
  it('distinguishes unclassified XMind groups from a real module named 未分类', async () => {
    const item = {
      code: 'A-C-1',
      title: 'case',
      moduleName: '未分类',
      priority: 'P2',
      executionStatus: 'pending',
      assignee: '',
      precondition: null,
      steps: [{ action: 'a', expected: 'b' }],
    };
    const rows = await parseXmindCases(
      await xmindFile('requirement', [
        { ...item, moduleId: null },
        { ...item, code: 'A-C-2', moduleId: 'real-module' },
      ]),
    );
    expect(rows.map((row) => row.moduleName)).toEqual(expect.arrayContaining(['', '未分类']));
  });
  it('reads the import Excel columns and paired multiline steps', async () => {
    const rows = await parseExcelCases(
      await excel([
        [
          '',
          '登录失败',
          '',
          '',
          '账号登录',
          '林沐',
          'P1',
          '浏览器',
          '',
          '',
          '已有账号',
          '1. 输入错误密码\n2. 点击登录',
          '1. 提示密码错误\n2. 保持登录页',
          '',
          '',
        ],
      ]),
    );
    expect(rows).toEqual([
      expect.objectContaining({
        row: 2,
        title: '登录失败',
        moduleName: '账号登录',
        method: '浏览器',
        steps: [
          { action: '输入错误密码', expected: '提示密码错误' },
          { action: '点击登录', expected: '保持登录页' },
        ],
      }),
    ]);
  });

  it('keeps embedded newlines inside numbered exported steps', async () => {
    const [row] = await parseExcelCases(
      await excel([
        [
          '',
          '登录失败',
          '',
          '',
          '账号登录',
          '',
          'P1',
          '浏览器',
          '',
          '',
          '',
          '1. 输入错误密码\n并点击登录\n2. 再次输入错误密码',
          '1. 提示密码错误\n保持在登录页\n2. 仍提示密码错误',
          '',
          '',
        ],
      ]),
    );
    expect(row?.steps).toEqual([
      { action: '输入错误密码\n并点击登录', expected: '提示密码错误\n保持在登录页' },
      { action: '再次输入错误密码', expected: '仍提示密码错误' },
    ]);
  });

  it('reads XMind export branches as module/case/step input', async () => {
    const bytes = await xmindFile('需求：登录', [
      {
        code: 'A-C-1',
        title: '登录失败',
        moduleId: 'module-1',
        moduleName: '账号登录',
        priority: 'P1',
        executionStatus: 'pending',
        assignee: '林沐',
        precondition: '已有账号',
        steps: [{ action: '输入错误密码', expected: '提示密码错误' }],
      },
    ]);
    await expect(parseXmindCases(bytes)).resolves.toEqual([
      expect.objectContaining({
        row: 1,
        title: '登录失败',
        moduleName: '账号登录',
        assigneeName: '林沐',
        priority: 'P1',
        steps: [{ action: '输入错误密码', expected: '提示密码错误' }],
      }),
    ]);
  });
});
