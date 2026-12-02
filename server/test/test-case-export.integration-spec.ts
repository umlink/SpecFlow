import { afterAll, beforeAll, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { parseXmindCases } from '../src/modules/testing/testing-import-parser.js';
import { newId } from '../src/common/utils/id.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';

let f: ScopedFixture;
const requirementId = newId(),
  otherRequirementId = newId(),
  foreignRequirementId = newId();
const caseIds = [newId(), newId(), newId()];
beforeAll(async () => {
  f = await scopedFixture();
  const otherProjectId = newId();
  await f.db.projects.create({
    data: {
      id: otherProjectId,
      tenantId: f.tenantId,
      key: 'OTHER',
      name: '其他项目',
      leaderId: f.leader.userId,
      createdBy: f.leader.userId,
    },
  });
  for (const [index, id] of [requirementId, otherRequirementId, foreignRequirementId].entries()) {
    await f.db.requirements.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: index === 2 ? otherProjectId : f.projectId,
        code: `FX-R-${index}`,
        title: `需求 ${index}`,
        priority: 'P2',
        status: 'confirmed',
        createdBy: f.member.userId,
      },
    });
  }
  for (const [index, id] of caseIds.entries()) {
    await f.db.testCases.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: index === 2 ? otherRequirementId : requirementId,
        code: `FX-C-${index}`,
        title: index === 0 ? '=1+1' : `用例 ${index}`,
        priority: 'P1',
        method: index === 1 ? 'api' : 'manual',
        state: index === 1 ? 'retired' : 'active',
        executionStatus: index === 1 ? 'failed' : 'passed',
        smokeStatus: index === 1 ? 'blocked' : 'pending',
        smokeNote: index === 1 ? '缺少调用权限。' : null,
        objectiveMd: '验证中文内容',
        preconditionMd: '已登录',
        testDataMd: '测试数据',
        stepsJson: [
          { stepId: 's1', action: '打开页面', expected: '显示页面内容' },
          { stepId: 's2', action: '点击按钮', expected: '显示成功反馈' },
        ],
        sourceRefsJson: [],
        createdBy: f.member.userId,
        updatedBy: f.member.userId,
      },
    });
  }
});
afterAll(async () => {
  await f?.cleanup();
});
const endpoint = '/exports/test-cases.xlsx';
async function sheet(query: string) {
  const response = await f.request(
    f.member,
    'GET',
    `${endpoint}?requirementId=${requirementId}${query}`,
  );
  expect(response.statusCode, response.body.slice(0, 100)).toBe(200);
  expect(response.headers['content-type']).toContain('spreadsheetml.sheet');
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(Readable.from([response.rawPayload]));
  const data = book.worksheets[0];
  if (!data) throw new Error('Missing exported worksheet');
  return data;
}
it('exports all requirement cases across batches with complete steps and literal formula text', async () => {
  const data = await sheet('&limit=1');
  expect(data.rowCount).toBe(3);
  expect(data.getRow(1).values).toContain('操作步骤');
  const row = [data.getRow(2), data.getRow(3)].find((item) => item.getCell(1).value === 'FX-C-0');
  expect(row?.getCell(2).value).toBe('=1+1');
  expect(row?.getCell(12).value).toBe('1. 打开页面\n2. 点击按钮');
  expect(row?.getCell(13).value).toBe('1. 显示页面内容\n2. 显示成功反馈');
  expect(row?.getCell(11).value).toBe('已登录');
});
it('uses the same state, execution, method, priority and code filters as the list', async () => {
  const data = await sheet(
    '&state=retired&executionStatus=failed&method=api&priority=P1&code=FX-C-1',
  );
  expect(data.rowCount).toBe(2);
  expect(data.getRow(2).getCell(1).value).toBe('FX-C-1');
  expect((await sheet('&code=NO-MATCH')).rowCount).toBe(1);
});
it('requires a valid requirement and rejects list cursors and invalid filters', async () => {
  for (const query of [
    '',
    '?requirementId=',
    '?requirementId=invalid',
    `?requirementId=${requirementId}&cursor=abc`,
    `?requirementId=${requirementId}&executionStatus=blocked`,
  ]) {
    expect((await f.request(f.member, 'GET', endpoint + query)).statusCode).toBe(400);
  }
});
it('applies the smoke filter in Excel and XMind without exporting the smoke notes', async () => {
  const data = await sheet('&smokeStatus=blocked');
  expect(data.rowCount).toBe(2);
  expect(data.getRow(2).getCell(1).value).toBe('FX-C-1');
  expect(data.getRow(1).values).not.toContain('冒烟说明');
  const response = await f.request(
    f.member,
    'GET',
    `/exports/test-cases.xmind?requirementId=${requirementId}&smokeStatus=blocked`,
  );
  expect(response.statusCode, response.body.slice(0, 100)).toBe(200);
  expect((await parseXmindCases(response.rawPayload)).map((item) => item.title)).toEqual([
    '用例 1',
  ]);
});
it('rejects project outsiders and requirements in a different project', async () => {
  expect(
    (await f.request(f.outsider, 'GET', `${endpoint}?requirementId=${requirementId}`)).statusCode,
  ).not.toBe(200);
  expect(
    (await f.request(f.member, 'GET', `${endpoint}?requirementId=${foreignRequirementId}`))
      .statusCode,
  ).toBe(404);
});
it('rejects overlong cells rather than truncating case contents', async () => {
  await f.db.testCases.update({
    where: { id: caseIds[0] },
    data: { preconditionMd: 'a'.repeat(32768) },
  });
  const response = await f.request(f.member, 'GET', `${endpoint}?requirementId=${requirementId}`);
  expect(response.statusCode).toBe(413);
  const xmind = await f.request(
    f.member,
    'GET',
    `/exports/test-cases.xmind?requirementId=${requirementId}`,
  );
  expect(xmind.statusCode).toBe(200);
  expect(
    (await parseXmindCases(xmind.rawPayload)).some(
      (item) => item.preconditionMd === 'a'.repeat(32768),
    ),
  ).toBe(true);
});
