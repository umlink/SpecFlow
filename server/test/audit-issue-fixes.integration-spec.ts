import { afterAll, beforeAll, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { defectResponse, defectList } from '../src/modules/defects/dto/defects.dto.js';
import { contentChangeContext as contentChangeReadResponse } from '../src/modules/requirements/dto/requirement-changes.dto.js';
import { newId } from '../src/common/utils/id.js';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';

let f: ScopedFixture;
let defectRequirementId: string;
beforeAll(async () => {
  f = await scopedFixture();
  const requirement = await f.request(f.member, 'POST', '/requirements', {
    title: 'Defect fixture requirement',
  });
  expect(requirement.statusCode, requirement.body).toBe(200);
  defectRequirementId = requirement.json<{ id: string }>().id;
});
afterAll(async () => {
  await f?.cleanup();
});
async function requirement(title: string) {
  const result = await f.request(f.member, 'POST', '/requirements', { title });
  expect(result.statusCode).toBe(200);
  return requirementResponse.parse(result.json<unknown>());
}
it('P3: mark-read server response already satisfies its contract', async () => {
  const r = await requirement('read contract');
  const result = await f.request(f.member, 'POST', `/requirements/${r.id}/content-change-reads`, {
    revision: 0,
  });
  expect(result.statusCode).toBe(200);
  expect(contentChangeReadResponse.safeParse(result.json<unknown>()).success).toBe(true);
});
it('creates the default version table in the organization timezone for a normal member', async () => {
  await f.db.tenantSettings.update({
    where: { tenantId: f.tenantId },
    data: { timezone: 'America/New_York' },
  });
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: 'default table',
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(requirementResponse.parse(response.json<unknown>()).descriptionMd).toContain('初始版本');
  const date = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(new Date())
    .replaceAll('/', '-');
  expect(requirementResponse.parse(response.json<unknown>()).descriptionMd).toContain(date);
});
it('unlinks defect mounts with reporter permission and rejects unrelated members', async () => {
  const created = await f.request(f.member, 'POST', '/defects', {
    requirementId: defectRequirementId,
    title: 'defect attachment',
  });
  const d = defectResponse.parse(created.json<unknown>());
  const attachmentId = newId(),
    referenceId = newId();
  await f.db.attachments.create({
    data: {
      id: attachmentId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      uploaderId: f.member.userId,
      storageKey: `review/${attachmentId}`,
      originalName: 'review.txt',
      mimeType: 'text/plain',
      sizeBytes: 1,
      status: 'active',
      uploadCompletedAt: new Date(),
    },
  });
  await f.db.attachmentReferences.create({
    data: {
      id: referenceId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      documentType: 'defect',
      documentId: d.id,
      attachmentId,
      referenceType: 'mount',
      createdBy: f.member.userId,
    },
  });
  await f.db.projectMembers.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      userId: f.outsider.userId,
      role: 'member',
      joinedAt: new Date(),
    },
  });
  expect(
    (
      await f.request(
        f.outsider,
        'DELETE',
        `/attachment-references/${referenceId}?version=${d.version}`,
      )
    ).statusCode,
  ).toBe(403);
  expect(
    (
      await f.request(
        f.member,
        'DELETE',
        `/attachment-references/${referenceId}?version=${d.version + 1}`,
      )
    ).statusCode,
  ).toBe(409);
  const result = await f.request(
    f.member,
    'DELETE',
    `/attachment-references/${referenceId}?version=${d.version}`,
  );
  expect(result.statusCode, result.body).toBe(204);
  expect(await f.db.attachmentReferences.count({ where: { id: referenceId } })).toBe(0);
});
it('defect pagination accepts its stable cursor and rejects changed filters', async () => {
  for (let n = 0; n < 2; n++) {
    expect(
      (await f.request(f.member, 'POST', '/defects', { title: `pagination-${n}` })).statusCode,
    ).toBe(200);
  }
  const first = await f.request(f.member, 'GET', '/defects?personScope=all&limit=1');
  const cursor = defectList.parse(first.json<unknown>()).pageInfo.nextCursor;
  expect(cursor).toBeTruthy();
  expect(
    (await f.request(f.leader, 'GET', `/defects?personScope=all&limit=1&cursor=${cursor}`))
      .statusCode,
  ).toBe(400);
  const second = await f.request(
    f.member,
    'GET',
    `/defects?personScope=all&limit=1&cursor=${cursor}`,
  );
  expect(second.statusCode).toBe(200);
  expect(defectList.parse(second.json<unknown>()).items[0]?.id).not.toBe(
    defectList.parse(first.json<unknown>()).items[0]?.id,
  );
  expect(
    (
      await f.request(
        f.member,
        'GET',
        `/defects?personScope=all&limit=1&scene=online&cursor=${cursor}`,
      )
    ).statusCode,
  ).toBe(400);
});
it('requirement deletion cleans modules', async () => {
  const r = await requirement('module delete');
  await f.db.requirementBusinessModules.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId: r.id,
      name: 'module',
    },
  });
  const result = await f.request(f.member, 'DELETE', `/requirements/${r.id}?version=${r.version}`);
  expect(result.statusCode, result.body).toBe(204);
  expect(await f.db.requirements.count({ where: { id: r.id } })).toBe(0);
});
it('defect patch rejects a mismatched source case and requirement', async () => {
  const a = await requirement('source A');
  const b = await requirement('source B');
  const caseId = newId();
  await f.db.testCases.create({
    data: {
      id: caseId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId: a.id,
      code: 'SCOPED-C-9009',
      title: 'source case',
      priority: 'P2',
      method: 'manual',
      stepsJson: [{ stepId: 's1', action: 'a', expected: 'b' }],
      sourceRefsJson: [],
      createdBy: f.member.userId,
      updatedBy: f.member.userId,
    },
  });
  const created = await f.request(f.member, 'POST', '/defects', {
    requirementId: defectRequirementId,
    title: 'source defect',
    sourceTestCaseId: caseId,
  });
  expect(created.statusCode, created.body).toBe(200);
  const d = defectResponse.parse(created.json<unknown>());
  const result = await f.request(f.member, 'PATCH', `/defects/${d.id}`, {
    version: d.version,
    requirementId: b.id,
  });
  expect(result.statusCode, result.body).toBe(400);
  const stored = await f.db.defects.findUniqueOrThrow({ where: { id: d.id } });
  expect(stored.requirementId).toBe(a.id);
  expect(stored.sourceTestCaseId).toBe(caseId);
  expect(
    (
      await f.request(f.member, 'PATCH', `/defects/${d.id}`, {
        version: d.version,
        requirementId: null,
      })
    ).statusCode,
  ).toBe(400);
  const exported = await f.request(
    f.member,
    'GET',
    `/exports/defects.xlsx?personScope=all&sourceTestCaseId=${caseId}`,
  );
  expect(exported.statusCode, exported.body).toBe(200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.read(Readable.from([exported.rawPayload]));
  expect(workbook.worksheets[0]?.rowCount).toBe(2);
});
it('keyword-filtered requirement export matches the list', async () => {
  await requirement('only-keyword-match');
  await requirement('not-matching-title');
  const result = await f.request(
    f.member,
    'GET',
    '/exports/requirements.xlsx?q=only-keyword-match',
  );
  expect(result.statusCode, result.body).toBe(200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(Readable.from([result.rawPayload]));
  const titles: string[] = [];
  book.worksheets[0]?.eachRow((row, n) => {
    if (n > 1) titles.push(row.getCell(3).text);
  });
  expect(titles).toEqual(['only-keyword-match']);
});
