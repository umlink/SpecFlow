import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { AppModule } from '../src/app.module.js';
import { createOpenApiDocument } from '../src/bootstrap/openapi.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { AuditModule } from '../src/modules/audit/audit.module.js';
import { ExportsModule } from '../src/modules/exports/exports.module.js';
import { ExportsService } from '../src/modules/exports/exports.service.js';
import { AuditRetentionService } from '../src/modules/audit/audit-retention.service.js';
import { auditResponseSchema } from '../src/modules/audit/dto/audit.dto.js';
import ExcelJS from 'exceljs';
import { xlsxChunks, EXPORT_MAX_BYTES, XLSX_MIME } from '../src/modules/exports/xlsx.js';
import { taskExportQuery } from '../src/modules/exports/dto/exports.dto.js';
import type { Actor } from '../src/modules/identity/actor.js';
import { taskList } from '../src/modules/tasks/dto/tasks.dto.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { runHeavyQuery } from '../src/common/utils/query-budget.js';
import { testDatabase } from './support/database.js';
const db = testDatabase(),
  tenantId = newId(),
  owner = newId(),
  member = newId(),
  outsider = newId(),
  platform = newId(),
  pid = newId(),
  req = newId(),
  taskA = newId(),
  taskB = newId();
const users = [owner, member, outsider, platform],
  tokens = new Map<string, string>(),
  actors = new Map<string, Actor>(),
  auditIds: string[] = [];
let app: NestFastifyApplication;
const today = todayIn('Asia/Shanghai');
function get(path: string, id = owner) {
  return app.inject({
    method: 'GET',
    url: '/api' + path,
    headers: { authorization: 'Bearer ' + tokens.get(id) },
  });
}
const project = '/tenants/' + tenantId + '/projects/' + pid;
async function audit(tenant: string | null, action: string, extra: object = {}) {
  const id = newId();
  auditIds.push(id);
  await db.auditLogs.create({
    data: {
      id,
      tenantId: tenant,
      actorUserId: owner,
      action,
      objectType: 'task',
      objectId: taskA,
      result: 'success',
      metadata: { version: 1, password: 'SECRET', body: 'business text', token: 'SECRET' },
      ...extra,
    },
  });
  return id;
}
async function readSheet(data: Buffer) {
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(Readable.from([data]));
  const sheet = book.getWorksheet(1);
  if (!sheet) throw new Error('Missing worksheet');
  return sheet;
}
beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [AppModule, AuditModule, ExportsModule],
  }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  for (const id of users) {
    await db.users.create({
      data: {
        id,
        email: id + '@exports.test',
        username: id,
        passwordHash: 'fixture',
        displayName: id,
        platformRole: id === platform ? 'platform_admin' : 'none',
      },
    });
    const sid = newId();
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId: id,
        familyId: sid,
        tokenHash: newId().replaceAll('-', '').padEnd(64, '0'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 86400000),
      },
    });
    actors.set(id, {
      userId: id,
      sessionId: sid,
      tokenVersion: 0,
      tenantId: id === platform ? null : tenantId,
      platformRole: id === platform ? 'platform_admin' : 'none',
    });
    tokens.set(
      id,
      await new JwtService().signAsync(
        { sub: id, sid, tokenVersion: 0, tenantId: id === platform ? null : tenantId },
        {
          secret: process.env.JWT_ACCESS_SECRET,
          algorithm: 'HS256',
          issuer: 'aiflow',
          audience: 'aiflow-web',
          expiresIn: 900,
        },
      ),
    );
  }
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Export test',
      slug: tenantId,
      ownerUserId: owner,
      status: 'active',
    },
  });
  await db.tenantSettings.create({ data: { tenantId, notificationDefaults: {} } });
  for (const id of [owner, member, outsider])
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: id === member ? 'member' : 'owner',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  await db.projects.create({
    data: {
      id: pid,
      tenantId,
      key: pid.slice(-12),
      name: 'Exports',
      leaderId: owner,
      createdBy: owner,
    },
  });
  for (const id of [owner, member])
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId: pid,
        userId: id,
        role: id === owner ? 'leader' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  await db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id: req,
      tenantId,
      projectId: pid,
      title: ' @danger',
      status: 'confirmed',
      priority: 'P1',
      assigneeId: member,
      createdBy: owner,
    },
  });
  for (const [id, status, title] of [
    [taskA, 'todo', '=SUM(1,2)'],
    [taskB, 'done', 'Done task'],
  ] as const)
    await db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id,
        tenantId,
        projectId: pid,
        requirementId: req,
        title,
        descriptionMd: 'PRIVATE FULL MARKDOWN',
        status,
        priority: 'P1',
        assigneeId: member,
        createdBy: owner,
        dueDate: calendarDate(today),
      },
    });
  await db.timeEntries.create({
    data: {
      id: newId(),
      tenantId,
      projectId: pid,
      userId: member,
      taskId: taskA,
      workDate: calendarDate(today),
      hours: '1.50',
      note: '\t=1+1',
      createdBy: member,
      updatedBy: member,
    },
  });
  await audit(tenantId, 'export.fixture');
  await audit(tenantId, 'export.other');
  await audit(null, 'platform.export.fixture');
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    await tx.auditLogs.deleteMany({ where: { OR: [{ tenantId }, { id: { in: auditIds } }] } });
    await tx.timeEntries.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await cleanupRequirementSources(tx, { tenantId });
    await tx.requirements.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId } });
    await tx.tenantMembers.deleteMany({ where: { tenantId } });
    await tx.tenants.deleteMany({ where: { id: tenantId } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await tx.users.deleteMany({ where: { id: { in: users } } });
  });
  await db.$disconnect();
});
describe('audit and exports real Fastify/MySQL', () => {
  it('declares Excel success and Problem Details errors as different media types', () => {
    const document = createOpenApiDocument(app);
    for (const kind of ['tasks', 'requirements', 'time-entries']) {
      const operation =
        document.paths['/api/tenants/{tenantId}/projects/{projectId}/exports/' + kind + '.xlsx']
          ?.get;
      const success = operation?.responses['200'],
        failure = operation?.responses['403'];
      if (!success || '$ref' in success || !failure || '$ref' in failure)
        throw new Error('Missing concrete Excel responses');
      expect(Object.keys(success.content ?? {})).toEqual([XLSX_MIME]);
      expect(Object.keys(failure.content ?? {})).toEqual(['application/json']);
      const rateLimit = operation?.responses['429'];
      if (!rateLimit || '$ref' in rateLimit) throw new Error('Missing rate limit response');
      expect(rateLimit.headers?.['Retry-After']).toBeDefined();
    }
  });
  it('separates tenant/platform logs, masks legacy metadata and binds stable audit cursors', async () => {
    const response = await get('/tenants/' + tenantId + '/audit-logs?limit=1');
    expect(response.statusCode, response.body).toBe(200);
    const data = auditResponseSchema.parse(response.json<unknown>());
    expect(data.total).toBe(2);
    expect(data.items[0]?.metadata).toEqual({ version: 1 });
    expect(data.items[0]?.actorName).toBe(owner);
    expect(data.items[0]?.objectProjectId).toBe(pid);
    expect(response.body).not.toContain('SECRET');
    const next = auditResponseSchema.parse(
      (
        await get('/tenants/' + tenantId + '/audit-logs?cursor=' + data.pageInfo.nextCursor)
      ).json<unknown>(),
    );
    expect(next.total).toBe(2);
    expect(next.items[0]?.id).not.toBe(data.items[0]?.id);
    expect((await get('/tenants/' + tenantId + '/audit-logs', member)).statusCode).toBe(403);
    expect((await get('/platform/audit-logs', owner)).statusCode).toBe(403);
    const platformData = auditResponseSchema.parse(
      (
        await get('/platform/audit-logs?action=platform.export.fixture&actorId=' + owner, platform)
      ).json<unknown>(),
    );
    expect(platformData.total).toBe(1);
    expect(platformData.items[0]?.action).toBe('platform.export.fixture');
  });
  it('exports the same task filter as the list with safe formula cells and no Markdown bodies', async () => {
    const query =
      'status=todo&priority=P1&assigneeId=' +
      member +
      '&requirementId=' +
      req +
      '&dueFrom=' +
      today +
      '&dueTo=' +
      today +
      '&unplanned=true&limit=1';
    const listed = taskList.parse((await get(project + '/tasks?' + query, member)).json<unknown>());
    expect(listed.total).toBe(1);
    const response = await get(project + '/exports/tasks.xlsx?' + query, member);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toBe(XLSX_MIME);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.headers['content-disposition']).toContain('tasks.xlsx');
    const sheet = await readSheet(response.rawPayload);
    expect(sheet.rowCount).toBe(2);
    expect(sheet.getCell('A2').value).toBe(taskA);
    expect(sheet.getCell('C2').value).toBe('=SUM(1,2)');
    expect(sheet.getCell('C2').type).toBe(ExcelJS.ValueType.String);
    expect(JSON.stringify(sheet.getSheetValues())).not.toContain('PRIVATE FULL MARKDOWN');
    const requirements = await get(
      project + '/exports/requirements.xlsx?status=confirmed&unplanned=true&limit=1',
      member,
    );
    expect(requirements.statusCode, requirements.body).toBe(200);
    const requirementSheet = await readSheet(requirements.rawPayload);
    expect(requirementSheet.getCell('C2').value).toBe(' @danger');
    expect(requirementSheet.getCell('C2').type).toBe(ExcelJS.ValueType.String);
  });
  it('restricts time export to project managers and preserves numeric hours and text notes', async () => {
    const path =
      project +
      '/exports/time-entries.xlsx?startDate=' +
      today +
      '&endDate=' +
      today +
      '&userId=' +
      member;
    expect((await get(path, member)).statusCode).toBe(403);
    expect((await get(path, outsider)).statusCode).toBe(404);
    const response = await get(path);
    expect(response.statusCode, response.body).toBe(200);
    const sheet = await readSheet(response.rawPayload);
    expect(sheet.getCell('G2').value).toBe(1.5);
    expect(sheet.getCell('G2').numFmt).toBe('0.00');
    expect(sheet.getCell('H2').value).toBe('\t=1+1');
    expect(sheet.getCell('H2').type).toBe(ExcelJS.ValueType.String);
    await db.projects.update({ where: { id: pid }, data: { status: 'archived' } });
    expect((await get(path)).statusCode).toBe(200);
    await db.projects.update({ where: { id: pid }, data: { status: 'active' } });
  });
  it('holds heavy-query admission under backpressure and aborts on midstream permission loss', async () => {
    const actor = actors.get(owner);
    if (!actor) throw new Error('Missing actor');
    const stream = await app
      .get(ExportsService)
      .open(actor, tenantId, pid, { kind: 'tasks', query: taskExportQuery.parse({ limit: 1 }) });
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slots = [runHeavyQuery(tenantId, () => hold), runHeavyQuery(tenantId, () => hold)];
    try {
      await expect(runHeavyQuery(tenantId, () => Promise.resolve())).rejects.toMatchObject({
        status: 429,
      });
    } finally {
      release();
      await Promise.all(slots);
    }
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: pid, userId: owner } },
      data: { status: 'removed' },
    });
    let text = '';
    await expect(
      (async () => {
        for await (const chunk of stream) {
          text += Buffer.isBuffer(chunk) ? chunk.toString() : String(chunk);
        }
      })(),
    ).rejects.toBeInstanceOf(Error);
    expect(text).not.toContain(taskB);
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: pid, userId: owner } },
      data: { status: 'active' },
    });
    await runHeavyQuery(tenantId, () => Promise.resolve());
  });
  it('releases admission after client cancellation without querying further batches', async () => {
    const actor = actors.get(owner);
    if (!actor) throw new Error('Missing actor');
    const stream = await app
      .get(ExportsService)
      .open(actor, tenantId, pid, { kind: 'tasks', query: taskExportQuery.parse({ limit: 1 }) });
    const closed = finished(stream).catch(() => undefined);
    stream.destroy();
    await closed;
    await new Promise((resolve) => setImmediate(resolve));
    await runHeavyQuery(tenantId, () => Promise.resolve());
  });
  it('stops a real HTTP download after client cancellation and releases the query slot', async () => {
    const ids = Array.from({ length: 100 }, () => newId());
    await db.tasks.createMany({
      data: ids.map((id) => ({
        code: fixtureCode('T'),
        id,
        tenantId,
        projectId: pid,
        title: 'abort fixture',
        priority: 'P1',
        status: 'todo',
        createdBy: owner,
      })),
    });
    try {
      await app.listen(0, '127.0.0.1');
      const address = await app.getUrl();
      const response = await fetch(address + '/api' + project + '/exports/tasks.xlsx?limit=1', {
        headers: { authorization: 'Bearer ' + tokens.get(owner) },
      });
      expect(response.status).toBe(200);
      const reader = response.body?.getReader();
      if (!reader) throw new Error('Missing response body');
      expect((await reader.read()).done).toBe(false);
      await reader.cancel();
      let released = false;
      for (let i = 0; i < 100; i++) {
        try {
          await runHeavyQuery(tenantId, () => Promise.resolve());
          released = true;
          break;
        } catch (error: unknown) {
          if (!(error instanceof Error)) throw error;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
      expect(released).toBe(true);
    } finally {
      await db.tasks.deleteMany({ where: { id: { in: ids } } });
    }
  });
  it('bounds source data before sending workbook bytes', async () => {
    async function* rows() {
      yield await Promise.resolve(['x'.repeat(EXPORT_MAX_BYTES)]);
    }
    const stream = Readable.from(xlsxChunks(['title'], rows()), { objectMode: false });
    let bytes = 0;
    await expect(
      (async () => {
        for await (const chunk of stream) {
          if (!Buffer.isBuffer(chunk)) throw new Error('Expected workbook bytes');
          bytes += chunk.length;
        }
      })(),
    ).rejects.toMatchObject({ status: 413, response: { code: 'EXPORT_TOO_LARGE' } });
    expect(bytes).toBe(0);
  });
  it('applies 180-day retention in batches and rolls back all shared changes in the test', async () => {
    const cutoff = new Date(Date.now() - 180 * 86400000);
    const oldIds = Array.from({ length: 1001 }, () => newId());
    await db.auditLogs.createMany({
      data: oldIds.map((id) => ({
        id,
        tenantId,
        actorUserId: owner,
        action: 'retention.fixture',
        objectType: 'task',
        result: 'success',
        metadata: {},
        createdAt: new Date('1970-01-01T00:00:00Z'),
      })),
    });
    const commit = await app
      .get(AuditRetentionService)
      .handler()
      .run(
        { before: cutoff.toISOString(), round: tenantId, page: 0 },
        { id: newId(), runToken: newId(), signal: new AbortController().signal },
      );
    if (typeof commit !== 'function') throw new Error('Expected job commit');
    await expect(
      db.$transaction(async (tx) => {
        const expiredBefore = await tx.auditLogs.count({ where: { createdAt: { lt: cutoff } } });
        expect(expiredBefore).toBeGreaterThanOrEqual(1001);
        await commit(tx);
        // Cleanup is global: older rows from other fixtures may fill this batch first.
        expect(await tx.auditLogs.count({ where: { createdAt: { lt: cutoff } } })).toBe(
          expiredBefore - 1000,
        );
        expect(await tx.auditLogs.count({ where: { tenantId, action: 'export.fixture' } })).toBe(1);
        expect(
          await tx.jobs.count({
            where: { dedupeKey: 'audit.retention.' + tenantId + '.1' },
          }),
        ).toBe(1);
        throw new Error('rollback retention test');
      }),
    ).rejects.toThrow('rollback retention test');
    expect(await db.auditLogs.count({ where: { id: { in: oldIds } } })).toBe(1001);
  });
});
