import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate } from '../src/common/utils/calendar.js';
let f: ScopedFixture;
const tasks = Array.from({ length: 6 }, () => newId());
const requirements = Array.from({ length: 3 }, () => newId());
const iterations = [newId(), newId()];
let taskCode = '',
  requirementCode = '';
beforeAll(async () => {
  f = await scopedFixture();
  for (const [i, id] of iterations.entries())
    await f.db.iterations.create({
      data: {
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        code: fixtureCode('I'),
        name: 'Export iteration ' + i,
        plannedStartDate: calendarDate('2026-10-01'),
        plannedEndDate: calendarDate('2026-11-30'),
        createdBy: f.leader.userId,
      },
    });
  for (const [i, id] of requirements.entries()) {
    const code = fixtureCode('R');
    if (i === 0) requirementCode = code;
    await f.db.requirements.create({
      data: {
        id,
        code,
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Export requirement ' + i,
        status: i === 1 ? 'draft' : 'confirmed',
        priority: i === 1 ? 'P2' : 'P1',
        assigneeId: i === 1 ? null : f.member.userId,
        iterationId: iterations[i] ?? null,
        createdBy: f.leader.userId,
      },
    });
  }
  for (const [i, id] of tasks.entries()) {
    const code = fixtureCode('T');
    if (i === 0) taskCode = code;
    await f.db.tasks.create({
      data: {
        id,
        code,
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Export task ' + i,
        status: i === 2 ? 'blocked' : i === 3 ? 'done' : 'todo',
        priority: i === 2 ? 'P2' : 'P1',
        assigneeId: [2, 4].includes(i) ? null : i === 5 ? f.leader.userId : f.member.userId,
        requirementId: requirements[i < 3 ? 0 : i === 5 ? 1 : 2],
        iterationId: i < 3 ? iterations[0] : i === 5 ? iterations[1] : null,
        parentTaskId: [1, 2].includes(i) ? tasks[0] : null,
        dueDate:
          i === 4
            ? null
            : calendarDate(
                i === 0 ? '2026-10-30' : i === 1 || i === 3 ? '2026-10-31' : '2026-11-02',
              ),
        createdBy: f.leader.userId,
      },
    });
  }
});
afterAll(async () => {
  await f?.cleanup();
});
async function sheetIds(kind: 'tasks' | 'requirements', query: string) {
  const response = await f.request(f.member, 'GET', `/exports/${kind}.xlsx?limit=1&${query}`);
  expect(response.statusCode, response.body).toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(Readable.from([response.rawPayload]));
  const sheet = book.getWorksheet(1);
  if (!sheet) throw Error('Missing worksheet');
  expect(sheet.getCell('A1').value).toBe('id');
  const ids: string[] = [];
  sheet.eachRow((row, index) => {
    if (index > 1) {
      const id = row.getCell(1).value;
      if (typeof id !== 'string') throw Error('Expected text ID');
      ids.push(id);
    }
  });
  expect(new Set(ids).size).toBe(ids.length);
  return ids.sort();
}
async function sameAsList(kind: 'tasks' | 'requirements', query: string) {
  const response = await f.request(f.member, 'GET', `/${kind}?limit=100&${query}`);
  expect(response.statusCode, response.body).toBe(200);
  const data = response.json<{ items: { id: string }[]; total: number }>();
  const ids = await sheetIds(kind, query);
  expect(ids, query).toEqual(data.items.map((row) => row.id).sort());
  expect(ids.length).toBe(data.total);
}
describe('Excel filters match real list queries across export batches', () => {
  it('matches task filters, combinations and full multi-page results', async () => {
    for (const query of [
      '',
      `code=${taskCode}`,
      `parentTaskId=${tasks[0]}`,
      `requirementId=${requirements[0]}`,
      'unassigned=true',
      'unplanned=true',
      `iterationId=${iterations[1]}`,
      `assigneeId=${f.member.userId}`,
      'dueFrom=2026-10-31&dueTo=2026-10-31',
      'unlinked=true',
      `status=todo&priority=P1&assigneeId=${f.member.userId}&iterationId=${iterations[0]}&requirementId=${requirements[0]}&dueFrom=2026-10-30&dueTo=2026-10-31`,
    ])
      await sameAsList('tasks', query);
    expect(await sheetIds('tasks', `code=${taskCode}`)).toEqual([tasks[0]]);
  });
  it('matches requirement filters including codes, unassigned and empty workbooks', async () => {
    for (const query of [
      '',
      `code=${requirementCode}`,
      'unassigned=true',
      'unplanned=true',
      `iterationId=${iterations[0]}`,
      `assigneeId=${f.member.userId}`,
      `iterationId=${newId()}`,
      `status=confirmed&priority=P1&assigneeId=${f.member.userId}&unplanned=true`,
    ])
      await sameAsList('requirements', query);
    expect(await sheetIds('requirements', `code=${requirementCode}`)).toEqual([requirements[0]]);
  });
  it('rejects list cursors, conflicting filters and callers outside the project', async () => {
    expect(
      (await f.request(f.member, 'GET', '/exports/tasks.xlsx?cursor=invalid')).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(
          f.member,
          'GET',
          `/exports/tasks.xlsx?unassigned=true&assigneeId=${f.member.userId}`,
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (await f.request(f.outsider, 'GET', `/exports/tasks.xlsx?code=${taskCode}`)).statusCode,
    ).toBe(404);
  });
  it('rejects the retired label filter rather than returning an unfiltered list or workbook', async () => {
    const query = `?labelId=${newId()}`;
    for (const path of [
      '/tasks',
      '/requirements',
      '/exports/tasks.xlsx',
      '/exports/requirements.xlsx',
    ])
      expect((await f.request(f.member, 'GET', path + query)).statusCode).toBe(400);
  });
});
