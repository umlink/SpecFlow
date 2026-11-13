import { describe, expect, it } from 'vitest';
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
          'Web',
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
