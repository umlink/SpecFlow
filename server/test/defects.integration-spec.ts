import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import * as dto from '../src/modules/defects/dto/defects.dto.js';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { z } from 'zod';

let f: ScopedFixture;
let requirementId: string;

beforeAll(async () => {
  f = await scopedFixture();
  const created = await f.request(f.member, 'POST', '/requirements', { title: '缺陷所属需求' });
  expect(created.statusCode, created.body).toBe(200);
  requirementId = created.json<{ id: string }>().id;
});
afterAll(async () => {
  await f?.cleanup();
});

async function create(extra: Record<string, unknown> = {}) {
  const response = await f.request(f.member, 'POST', '/defects', {
    title: '登录按钮失败',
    descriptionMd: '### 2. 实际结果\n\n点击后没有反应',
    requirementId,
    assigneeId: f.member.userId,
    ...extra,
  });
  expect(response.statusCode, response.body).toBe(200);
  return dto.defectResponse.parse(response.json<unknown>());
}

async function failedTestItem() {
  const requirementId = newId();
  await f.db.requirements.create({
    data: {
      id: requirementId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'FIXTURE-R-9001',
      title: '测试来源需求',
      priority: 'P2',
      status: 'confirmed',
      createdBy: f.member.userId,
    },
  });
  const caseId = newId();
  await f.db.testCases.create({
    data: {
      id: caseId,
      tenantId: f.tenantId,
      projectId: f.projectId,
      requirementId,
      code: 'FIXTURE-C-9001',
      title: '失败用例',
      priority: 'P2',
      method: 'manual',
      stepsJson: [{ stepId: 's1', action: '点击', expected: '成功' }],
      sourceRefsJson: [],
      state: 'active',
      createdBy: f.member.userId,
      updatedBy: f.member.userId,
    },
  });
  return caseId;
}

describe('defects lifecycle', () => {
  it('replays a legacy request and response without changing its key or creating another defect', async () => {
    const key = newId();
    const body = { title: '旧客户端重试', assigneeId: null, requirementId };
    const first = await f.request(f.member, 'POST', '/defects', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const original = dto.defectResponse.parse(first.json<unknown>());
    const legacySnapshot = z.record(z.string(), z.json()).parse(first.json<unknown>());
    delete legacySnapshot.scene;
    delete legacySnapshot.category;
    legacySnapshot.expectedMd = '旧版期望结果';
    const { scene, category, ...legacyBody } = dto.defectCreate.parse(body);
    expect(scene).toBeUndefined();
    expect(category).toBeUndefined();
    expect(legacyBody.title).toBe(body.title);
    await f.db.idempotencyKeys.updateMany({
      where: { tenantId: f.tenantId, userId: f.member.userId, key },
      data: { responseJson: legacySnapshot },
    });
    const replay = await f.request(f.member, 'POST', '/defects', body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    const restored = dto.defectResponse.parse(replay.json<unknown>());
    expect(restored.id).toBe(original.id);
    expect(restored.scene).toBe('offline');
    expect(replay.json<unknown>()).toMatchObject({ category: null });
    expect(replay.json<unknown>()).not.toHaveProperty('expectedMd');
    expect(await f.db.defects.count({ where: { tenantId: f.tenantId, title: body.title } })).toBe(
      1,
    );
    await f.db.defectStatusHistories.deleteMany({ where: { defectId: original.id } });
    await f.db.defects.delete({ where: { id: original.id } });
  });
  it('filters categorized and unclassified defects and protects category edits with versions', async () => {
    const title = '类型筛选缺陷';
    const legacy = await create({ title });
    const categorized = await create({ title, category: 'FUNCTIONAL' });
    expect(legacy.category).toBeNull();
    expect(categorized.category).toBe('FUNCTIONAL');
    const listByCategory = async (category: string) => {
      const query = new URLSearchParams({ personScope: 'all', keyword: title, category });
      const response = await f.request(f.member, 'GET', `/defects?${query}`);
      expect(response.statusCode, response.body).toBe(200);
      return dto.defectList.parse(response.json<unknown>()).items.map((item) => item.id);
    };
    expect(await listByCategory('UNCLASSIFIED')).toEqual([legacy.id]);
    expect(await listByCategory('FUNCTIONAL')).toEqual([categorized.id]);
    const exported = await f.request(
      f.member,
      'GET',
      `/exports/defects.xlsx?personScope=all&category=FUNCTIONAL`,
    );
    expect(exported.statusCode, exported.body).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.read(Readable.from([exported.rawPayload]));
    expect(book.getWorksheet(1)?.rowCount).toBe(2);
    expect(book.getWorksheet(1)?.getCell('A2').value).toBe(categorized.code);
    for (const category of ['functional', ['FUNCTIONAL'], 'UNCLASSIFIED', null]) {
      const rejected = await f.request(f.member, 'POST', '/defects', {
        title,
        requirementId,
        category,
      });
      expect(rejected.statusCode, rejected.body).toBe(400);
    }
    const patch = { version: legacy.version, category: 'UNCLEAR_REQUIREMENT' };
    const updated = await f.request(f.member, 'PATCH', `/defects/${legacy.id}`, patch);
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json<unknown>()).toMatchObject({ category: patch.category, status: 'reported' });
    expect((await f.request(f.member, 'PATCH', `/defects/${legacy.id}`, patch)).statusCode).toBe(
      409,
    );
    expect(await listByCategory('UNCLASSIFIED')).toEqual([]);
    expect(await listByCategory('UNCLEAR_REQUIREMENT')).toEqual([legacy.id]);
    const row = await f.db.defects.findUniqueOrThrow({ where: { id: legacy.id } });
    expect(row.category).toBe(patch.category);
    const ids = [legacy.id, categorized.id];
    await f.db.defectStatusHistories.deleteMany({ where: { defectId: { in: ids } } });
    await f.db.defects.deleteMany({ where: { id: { in: ids } } });
  });
  it('persists scenes, defaults to offline, filters within scope and validates edits', async () => {
    const legacy = await create({ assigneeId: null });
    expect(legacy.scene).toBe('offline');
    const online = await create({ scene: 'online', title: '线上缺陷', assigneeId: null });
    expect((await f.db.defects.findUniqueOrThrow({ where: { id: online.id } })).scene).toBe(
      'online',
    );
    const filtered = dto.defectList.parse(
      (await f.request(f.member, 'GET', '/defects?personScope=all&scene=online')).json<unknown>(),
    );
    expect(filtered.items.map((item) => item.id)).toEqual([online.id]);
    const exported = await f.request(
      f.member,
      'GET',
      '/exports/defects.xlsx?personScope=all&scene=online',
    );
    expect(exported.statusCode, exported.body).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.read(Readable.from([exported.rawPayload]));
    const sheet = book.getWorksheet(1);
    if (!sheet) throw new Error('Missing worksheet');
    const header = sheet.getRow(1).values;
    if (!Array.isArray(header)) throw new Error('Missing column headers');
    const sceneColumn = header.indexOf('scene');
    expect(sceneColumn).toBeGreaterThan(0);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell(2, sceneColumn).value).toBe('线上');
    expect(
      (await f.request(f.member, 'POST', '/defects', { title: '无效场景', scene: 'production' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await f.request(f.member, 'GET', '/defects?personScope=all&scene=production')).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.outsider, 'PATCH', `/defects/${online.id}`, {
          version: online.version,
          scene: 'offline',
        })
      ).statusCode,
    ).not.toBe(200);
    const changed = await f.request(f.member, 'PATCH', `/defects/${online.id}`, {
      version: online.version,
      scene: 'offline',
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(dto.defectResponse.parse(changed.json<unknown>()).scene).toBe('offline');
    expect(
      (
        await f.request(f.member, 'PATCH', `/defects/${online.id}`, {
          version: online.version,
          scene: 'online',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await f.request(f.member, 'PATCH', `/defects/${online.id}`, {
          version: online.version + 1,
          scene: 'invalid',
        })
      ).statusCode,
    ).toBe(400);
    expect((await f.db.defects.findUniqueOrThrow({ where: { id: online.id } })).scene).toBe(
      'offline',
    );
    // Keep the fixture count unchanged for the following list assertions.
    await f.db.defectStatusHistories.deleteMany({
      where: { defectId: { in: [legacy.id, online.id] } },
    });
    await f.db.defects.deleteMany({ where: { id: { in: [legacy.id, online.id] } } });
  });
  it('creates immediately, defaults to assignee, and exposes reported-by-me filter', async () => {
    const mine = await create();
    await create({ assigneeId: f.leader.userId, title: '另一个缺陷' });
    const assigned = dto.defectList.parse(
      (await f.request(f.member, 'GET', '/defects')).json<unknown>(),
    );
    expect(assigned.items.map((item) => item.id)).toContain(mine.id);
    expect(assigned.items.every((item) => item.assignee?.id === f.member.userId)).toBe(true);
    const reported = dto.defectList.parse(
      (await f.request(f.member, 'GET', '/defects?personScope=reported_by_me')).json<unknown>(),
    );
    expect(reported.total).toBe(2);
    const selected = dto.defectList.parse(
      (
        await f.request(
          f.member,
          'GET',
          `/defects?personScope=selected&personField=assignee&personIds=${f.leader.userId}`,
        )
      ).json<unknown>(),
    );
    expect(selected.items.every((item) => item.assignee?.id === f.leader.userId)).toBe(true);
  });

  it('creates directly from a test case and preserves its source snapshot', async () => {
    const itemId = await failedTestItem();
    const response = await f.request(f.member, 'POST', '/defects', {
      title: '测试发现的缺陷',
      sourceTestCaseId: itemId,
    });
    expect(response.statusCode, response.body).toBe(200);
    const defect = dto.defectResponse.parse(response.json<unknown>());
    expect(defect.status).toBe('reported');
    expect(defect.source?.testCaseId).toBe(itemId);
    expect(defect.source?.caseCode).toContain('FIXTURE-C-');
    expect(defect.descriptionMd).toBeNull();
  });

  it('enforces fixed transitions, reasons, version and idempotent replay', async () => {
    const row = await create();
    const key = newId();
    const started = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/transition`,
      { version: row.version, to: 'in_progress' },
      key,
    );
    expect(started.statusCode, started.body).toBe(200);
    const replay = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/transition`,
      { version: row.version, to: 'in_progress' },
      key,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(started.json());
    const fixed = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: 1,
      to: 'ready_for_retest',
      resolution: 'fixed',
      reasonMd: '已修复并提交检查。',
    });
    expect(fixed.statusCode, fixed.body).toBe(200);
    const closed = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: 2,
      to: 'closed',
      resolution: 'fixed',
      reasonMd: '回归通过。',
    });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(dto.defectResponse.parse(closed.json<unknown>()).status).toBe('closed');
    expect(
      (
        await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
          version: 3,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('records a single transition when different requests race with the same version', async () => {
    const defect = await create();
    const path = `/defects/${defect.id}/transition`;
    const transition = { version: defect.version, to: 'in_progress' };
    const responses = await Promise.all([
      f.request(f.member, 'POST', path, transition, newId()),
      f.request(f.member, 'POST', path, transition, newId()),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.statusCode === 409)?.json()).toMatchObject({
      code: errorCodeNumbers.VERSION_CONFLICT,
    });
    expect(
      await f.db.defectStatusHistories.count({
        where: { defectId: defect.id, toStatus: 'in_progress' },
      }),
    ).toBe(1);
  });

  it('protects the requirement association, including after a defect closes', async () => {
    const missing = await f.request(f.member, 'POST', '/defects', { title: 'Missing requirement' });
    expect(missing.statusCode, missing.body).toBe(400);
    const parent = await f.request(f.member, 'POST', '/requirements', {
      title: 'Protected requirement',
    });
    expect(parent.statusCode, parent.body).toBe(200);
    const requirement = parent.json<{ id: string; version: number }>();
    const defect = await create({ requirementId: requirement.id });
    const unlink = await f.request(f.member, 'PATCH', `/defects/${defect.id}`, {
      version: defect.version,
      requirementId: null,
    });
    expect(unlink.statusCode, unlink.body).toBe(400);
    const closing = await f.request(f.member, 'POST', `/defects/${defect.id}/transition`, {
      version: defect.version,
      to: 'closed',
      resolution: 'duplicate',
    });
    expect(closing.statusCode, closing.body).toBe(200);
    const version = dto.defectResponse.parse(closing.json<unknown>()).version;
    const edit = await f.request(f.member, 'PATCH', `/defects/${defect.id}`, {
      version,
      title: 'Forbidden',
    });
    expect(edit.statusCode, edit.body).toBe(409);
    const remove = await f.request(
      f.member,
      'DELETE',
      `/requirements/${requirement.id}?version=${requirement.version}`,
    );
    expect(remove.statusCode, remove.body).toBe(409);
    const noReason = await f.request(f.member, 'POST', `/defects/${defect.id}/transition`, {
      version,
      to: 'reopened',
    });
    expect(noReason.statusCode, noReason.body).toBe(400);
    const reopened = await f.request(f.member, 'POST', `/defects/${defect.id}/transition`, {
      version,
      to: 'reopened',
      reasonMd: 'Still occurs',
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(dto.defectResponse.parse(reopened.json<unknown>())).toMatchObject({
      requirement: { id: requirement.id },
      status: 'reopened',
      resolution: null,
      closedAt: null,
    });
  });

  it('preserves both report nodes across a stale write, a replay, and retest failure', async () => {
    const defect = await create();
    const current = await f.request(f.member, 'POST', `/defects/${defect.id}/transition`, {
      version: 0,
      to: 'in_progress',
    });
    expect(current.statusCode, current.body).toBe(200);
    const reportPath = `/defects/${defect.id}/ci-callback`;
    const key = newId();
    const failed = {
      version: 1,
      result: 'not_fixed',
      commitSha: 'first',
      summaryMd: 'Still broken',
    };
    const reported = await f.request(f.member, 'POST', reportPath, failed, key);
    expect(reported.statusCode, reported.body).toBe(200);
    expect(dto.defectResponse.parse(reported.json<unknown>()).version).toBe(2);
    expect((await f.request(f.member, 'POST', reportPath, failed, key)).json()).toEqual(
      reported.json(),
    );
    expect((await f.request(f.member, 'POST', reportPath, failed)).statusCode).toBe(409);
    const fixed = await f.request(f.member, 'POST', reportPath, {
      version: 2,
      result: 'fix_available',
      commitSha: 'second',
    });
    expect(fixed.statusCode, fixed.body).toBe(200);
    const reopened = await f.request(f.member, 'POST', `/defects/${defect.id}/transition`, {
      version: 3,
      to: 'reopened',
      reasonMd: 'Retest fails',
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(dto.defectResponse.parse(reopened.json<unknown>())).toMatchObject({
      status: 'reopened',
      resolution: null,
      fixedAt: null,
    });
    const history = await f.request(f.member, 'GET', `/defects/${defect.id}/history`);
    expect(history.statusCode, history.body).toBe(200);
    const reports = dto.defectHistory
      .parse(history.json<unknown>())
      .items.filter((item) => item.evidence);
    expect(reports.map((item) => [item.action, item.evidence?.commitSha])).toEqual([
      ['fix_available', 'second'],
      ['not_fixed', 'first'],
    ]);
  });

  it('serializes requirement deletion with defect creation without detaching a defect', async () => {
    const parent = await f.request(f.member, 'POST', '/requirements', {
      title: 'Association race',
    });
    expect(parent.statusCode, parent.body).toBe(200);
    const requirement = parent.json<{ id: string; version: number }>();
    const [creating, deleting] = await Promise.all([
      f.request(f.member, 'POST', '/defects', {
        title: 'Linked race defect',
        requirementId: requirement.id,
      }),
      f.request(
        f.member,
        'DELETE',
        `/requirements/${requirement.id}?version=${requirement.version}`,
      ),
    ]);
    if (creating.statusCode === 200) {
      expect(deleting.statusCode, deleting.body).toBe(409);
      const defect = dto.defectResponse.parse(creating.json<unknown>());
      expect(await f.db.defects.findUniqueOrThrow({ where: { id: defect.id } })).toMatchObject({
        requirementId: requirement.id,
      });
    } else {
      expect(creating.statusCode, creating.body).toBe(404);
      expect(deleting.statusCode, deleting.body).toBe(204);
      expect(
        await f.db.defects.count({ where: { tenantId: f.tenantId, title: 'Linked race defect' } }),
      ).toBe(0);
    }
  });

  it('exports the same project-scoped defect view as xlsx', async () => {
    await create({ title: '导出缺陷' });
    const response = await f.request(
      f.member,
      'GET',
      '/exports/defects.xlsx?personScope=reported_by_me',
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  it('accepts an idempotent CI fix callback and moves the defect to retest', async () => {
    const row = await create({ title: 'CI 回调缺陷' });
    const started = await f.request(f.member, 'POST', `/defects/${row.id}/transition`, {
      version: row.version,
      to: 'in_progress',
    });
    expect(started.statusCode, started.body).toBe(200);
    const key = newId();
    const payload = {
      version: 1,
      result: 'fix_available',
      summaryMd: '自动化检查通过。',
      commitSha: 'abc123',
      branch: 'fix/login',
      pullRequestUrl: 'https://example.test/pr/1',
      ciRunUrl: 'https://example.test/run/1',
      clientName: 'Codecode CI',
      checks: [{ name: 'unit', status: 'passed' }],
    };
    const fixed = await f.request(f.member, 'POST', `/defects/${row.id}/ci-callback`, payload, key);
    expect(fixed.statusCode, fixed.body).toBe(200);
    const result = dto.defectResponse.parse(fixed.json<unknown>());
    expect(result.status).toBe('ready_for_retest');
    expect(result.latestFix?.commitSha).toBe('abc123');
    const replay = await f.request(
      f.member,
      'POST',
      `/defects/${row.id}/ci-callback`,
      payload,
      key,
    );
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(fixed.json());
  });

  it('reuses the project comment surface for defect discussions', async () => {
    const row = await create({ title: '评论关联缺陷' });
    const created = await f.request(f.member, 'POST', '/comments', {
      documentType: 'defect',
      documentId: row.id,
      bodyMd: '补充复现环境。',
      mentions: [],
      attachments: { mountIds: [] },
    });
    expect(created.statusCode, created.body).toBe(200);
    const list = await f.request(
      f.member,
      'GET',
      `/comments?documentType=defect&documentId=${row.id}`,
    );
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json<{ total: number }>().total).toBe(1);
  });
  it('replays a create with its original key without persisting a duplicate', async () => {
    const key = newId();
    const body = { title: '创建结果丢失后重试', requirementId, attachments: { mountIds: [] } };
    const first = await f.request(f.member, 'POST', '/defects', body, key);
    expect(first.statusCode, first.body).toBe(200);
    const replay = await f.request(f.member, 'POST', '/defects', body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(first.json());
    const conflict = await f.request(
      f.member,
      'POST',
      '/defects',
      { ...body, title: '变更原提交' },
      key,
    );
    expect(conflict.statusCode, conflict.body).toBe(409);
    expect(
      await f.db.defects.count({
        where: { tenantId: f.tenantId, projectId: f.projectId, title: body.title },
      }),
    ).toBe(1);
  });

  it('commits a priority edit with its history and audit, and rejects the competing version', async () => {
    const row = await create();
    const path = `/defects/${row.id}`;
    const results = await Promise.all([
      f.request(f.member, 'PATCH', path, { version: row.version, priority: 'P0' }),
      f.request(f.member, 'PATCH', path, { version: row.version, priority: 'P1' }),
    ]);
    expect(results.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const saved = results.find((response) => response.statusCode === 200);
    const detail = await f.request(f.member, 'GET', path);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json()).toEqual(saved?.json());
    const expectedEdit = {
      tenantId: f.tenantId,
      projectId: f.projectId,
      defectId: row.id,
      action: 'edit',
    };
    expect(await f.db.defectStatusHistories.findMany({ where: expectedEdit })).toMatchObject([
      {
        fromStatus: row.status,
        toStatus: row.status,
        defectVersion: row.version + 1,
        source: 'web',
      },
    ]);
    expect(
      await f.db.auditLogs.count({
        where: {
          tenantId: f.tenantId,
          objectId: row.id,
          action: 'defect.update',
          actorUserId: f.member.userId,
        },
      }),
    ).toBe(1);
  });

  it.skipIf(process.env.DEFECT_PRIORITY_SQL_COMMAND !== '1')(
    'rolls priority and history back when the procedure audit insert fails',
    async () => {
      const defect = await create();
      const existingAudit = await f.db.auditLogs.findFirstOrThrow({
        where: { tenantId: f.tenantId, objectId: defect.id },
        select: { id: true },
      });
      await expect(
        f.db.$transaction(
          (tx) => tx.$queryRaw`CALL specflow_edit_defect_priority(
        ${f.tenantId}, ${f.projectId}, ${defect.id}, ${defect.version}, 'P0', ${f.member.userId},
        'web', ${newId()}, ${existingAudit.id}
      )`,
        ),
      ).rejects.toMatchObject({ code: 'P2010' });
      expect(await f.db.defects.findUnique({ where: { id: defect.id } })).toMatchObject({
        priority: defect.priority,
        version: defect.version,
      });
      expect(
        await f.db.defectStatusHistories.count({
          where: { tenantId: f.tenantId, defectId: defect.id, action: 'edit' },
        }),
      ).toBe(0);
    },
  );
});
