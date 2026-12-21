import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { fixtureCode } from './support/business-code.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { InsightsModule } from '../src/modules/insights/insights.module.js';
import {
  workbenchResponseSchema,
  workbenchOverviewResponseSchema,
  workbenchRequirementsResponseSchema,
  workbenchDefectsResponseSchema,
  workbenchRecentResponseSchema,
  workbenchRecentTasksResponseSchema,
  workbenchRecentRequirementsResponseSchema,
  myTasksResponseSchema,
  searchResponseSchema,
} from '../src/modules/insights/dto/workbench-search.dto.js';
import { newId } from '../src/common/utils/id.js';
import { calendarDate, todayIn } from '../src/common/utils/calendar.js';
import { testDatabase } from './support/database.js';
const db = testDatabase(),
  tenantId = newId(),
  otherTenant = newId(),
  userId = newId(),
  owner = newId(),
  p1 = newId(),
  hidden = newId(),
  archived = newId(),
  requirement = newId(),
  literal = newId();
const tokens = new Map<string, string>();
let app: NestFastifyApplication;
const today = todayIn('Asia/Shanghai'),
  shift = (n: number) => {
    const d = calendarDate(today);
    d.setUTCDate(d.getUTCDate() + n);
    return calendarDate(d.toISOString().slice(0, 10));
  };
function get(path: string, user = userId, tid = tenantId) {
  return app.inject({
    method: 'GET',
    url: '/api/tenants/' + tid + path,
    headers: { authorization: 'Bearer ' + tokens.get(user) },
  });
}
beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule, InsightsModule] }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  for (const id of [userId, owner]) {
    await db.users.create({
      data: {
        id,
        email: id + '@workbench.test',
        username: id,
        passwordHash: 'fixture',
        displayName: id,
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
    tokens.set(
      id,
      await new JwtService().signAsync(
        { sub: id, sid, tokenVersion: 0, tenantId },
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
  for (const id of [tenantId, otherTenant])
    await db.tenants.create({
      data: { id, name: 'Workbench', slug: id, ownerUserId: owner, status: 'active' },
    });
  await db.tenantSettings.create({ data: { tenantId, notificationDefaults: {} } });
  for (const id of [userId, owner])
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId: id,
        role: id === owner ? 'owner' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  for (const id of [p1, hidden, archived])
    await db.projects.create({
      data: {
        id,
        tenantId,
        key: id.slice(-12),
        name: 'Project ' + id,
        leaderId: owner,
        createdBy: owner,
        status: id === archived ? 'archived' : 'active',
      },
    });
  for (const id of [p1, archived])
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId: id,
        userId,
        role: 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  for (let i = 0; i < 7; i++)
    await db.tasks.create({
      data: {
        id: newId(),
        tenantId,
        projectId: p1,
        title: '敏捷逾期 ' + i,
        code: fixtureCode('T'),
        descriptionMd: '**plain excerpt**',
        status: 'todo',
        priority: 'P1',
        assigneeId: userId,
        dueDate: shift(-1),
        createdBy: owner,
      },
    });
  for (const [name, status, date, pid] of [
    ['today', 'todo', shift(0), p1],
    ['next', 'in_progress', shift(7), p1],
    ['far', 'blocked', shift(8), p1],
    ['none', 'todo', null, p1],
    ['done', 'done', shift(-1), p1],
    ['cancel', 'cancelled', shift(-1), p1],
    ['hidden', 'todo', shift(0), hidden],
    ['archived', 'todo', shift(0), archived],
  ] as const)
    await db.tasks.create({
      data: {
        id: newId(),
        tenantId,
        projectId: pid,
        title: '敏捷 ' + name,
        code: fixtureCode('T'),
        priority: 'P1',
        status,
        assigneeId: userId,
        dueDate: date,
        createdBy: owner,
      },
    });
  await db.tasks.create({
    data: {
      code: fixtureCode('T'),
      id: literal,
      tenantId,
      projectId: p1,
      title: 'literal %_ token',
      priority: 'P1',
      status: 'done',
      createdBy: owner,
    },
  });
  await db.requirements.create({
    data: {
      code: fixtureCode('R'),
      id: requirement,
      tenantId,
      projectId: p1,
      title: '敏捷需求',
      descriptionMd: '<b>body</b>',
      priority: 'P1',
      assigneeId: userId,
      createdBy: owner,
    },
  });
  for (const [documentId, deletedAt] of [
    [requirement, null],
    [requirement, new Date()],
    [newId(), null],
  ] as const)
    await db.comments.create({
      data: {
        id: newId(),
        tenantId,
        projectId: p1,
        documentType: 'requirement',
        documentId,
        authorId: userId,
        bodyMd: '敏捷讨论 **text**',
        deletedAt,
      },
    });
});
afterAll(async () => {
  await app?.close();
  await db.$transaction(async (tx) => {
    await tx.comments.deleteMany({ where: { tenantId } });
    await tx.tasks.deleteMany({ where: { tenantId } });
    await cleanupRequirementSources(tx, { tenantId });
    await tx.requirements.deleteMany({ where: { tenantId } });
    await tx.projectMembers.deleteMany({ where: { tenantId } });
    await tx.projects.deleteMany({ where: { tenantId } });
    await tx.tenantSettings.deleteMany({ where: { tenantId } });
    await tx.tenantMembers.deleteMany({ where: { tenantId } });
    await tx.tenants.deleteMany({ where: { id: { in: [tenantId, otherTenant] } } });
    await tx.refreshTokens.deleteMany({ where: { userId: { in: [userId, owner] } } });
    await tx.users.deleteMany({ where: { id: { in: [userId, owner] } } });
  });
  await db.$disconnect();
});
describe('workbench and search real Fastify/MySQL', () => {
  it('returns exact four groups capped at five and includes farther dates in all tasks', async () => {
    const response = await get('/workbench');
    expect(response.statusCode, response.body).toBe(200);
    const data = workbenchResponseSchema.parse(response.json<unknown>());
    expect(data.groups.overdue.count).toBe(7);
    expect(data.groups.overdue.items).toHaveLength(5);
    expect(data.groups.today.count).toBe(1);
    expect(data.groups.next7Days.count).toBe(1);
    expect(data.groups.noDueDate.count).toBe(1);
    expect(data.allTasksTotal).toBe(11);
    expect(data.requirements.total).toBe(1);
    expect(data.recent.every((row) => row.project.id === p1)).toBe(true);
    const overview = workbenchOverviewResponseSchema.parse(
      (await get('/workbench/overview')).json<unknown>(),
    );
    expect(overview.groups.overdue.count).toBe(data.groups.overdue.count);
    expect(overview.allTasksTotal).toBe(data.allTasksTotal);
    const requirements = workbenchRequirementsResponseSchema.parse(
      (await get('/workbench/requirements')).json<unknown>(),
    );
    expect(requirements.total).toBe(data.requirements.total);
    const defects = workbenchDefectsResponseSchema.parse(
      (await get('/workbench/defects')).json<unknown>(),
    );
    expect(defects.assigned.count).toBe(data.defects.assigned.count);
    const recent = workbenchRecentResponseSchema.parse(
      (await get('/workbench/recent')).json<unknown>(),
    );
    expect(recent.recent).toEqual(data.recent);
    const recentTasks = workbenchRecentTasksResponseSchema.parse(
      (await get('/workbench/recent/tasks')).json<unknown>(),
    );
    const recentRequirements = workbenchRecentRequirementsResponseSchema.parse(
      (await get('/workbench/recent/requirements')).json<unknown>(),
    );
    expect(
      [...recentTasks.recent, ...recentRequirements.recent]
        .sort(
          (left, right) =>
            right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id),
        )
        .slice(0, 10),
    ).toEqual(recent.recent);
    let url = '/my-tasks?limit=3',
      total = 0;
    const seen = new Set<string>();
    for (let page = 0; page < 5; page++) {
      const response = await get(url);
      expect(response.statusCode, response.body).toBe(200);
      const data = myTasksResponseSchema.parse(response.json<unknown>());
      expect(data.total).toBe(11);
      for (const row of data.items) {
        expect(seen.has(row.id)).toBe(false);
        seen.add(row.id);
      }
      total += data.items.length;
      if (!data.pageInfo.nextCursor) break;
      url = '/my-tasks?limit=3&cursor=' + data.pageInfo.nextCursor;
    }
    expect(total).toBe(11);
  });
  it('filters my-tasks by due-date group and binds cursors to the requested group', async () => {
    for (const [group, total] of [
      ['overdue', 7],
      ['today', 1],
      ['next7Days', 1],
      ['noDueDate', 1],
    ] as const) {
      const response = await get('/my-tasks?limit=100&group=' + group);
      expect(response.statusCode, response.body).toBe(200);
      const data = myTasksResponseSchema.parse(response.json<unknown>());
      expect(data.total, group).toBe(total);
      for (const row of data.items) {
        if (group === 'noDueDate') expect(row.dueDate, row.id).toBeNull();
        else if (group === 'overdue') expect(row.dueDate && row.dueDate < today, row.id).toBe(true);
        else if (group === 'today') expect(row.dueDate, row.id).toBe(today);
        else
          expect(
            row.dueDate &&
              row.dueDate > today &&
              row.dueDate <= shift(7).toISOString().slice(0, 10),
            row.id,
          ).toBe(true);
      }
    }
    const plain = myTasksResponseSchema.parse((await get('/my-tasks?limit=1')).json<unknown>());
    if (!plain.pageInfo.nextCursor) throw new Error('Expected a second page');
    expect(
      (await get('/my-tasks?limit=1&group=overdue&cursor=' + plain.pageInfo.nextCursor)).statusCode,
    ).toBe(400);
    expect((await get('/my-tasks?group=week')).statusCode).toBe(400);
  });
  it('returns the same first eight matches without totals in the command palette', async () => {
    for (const term of ['敏捷', '敏']) {
      const q = encodeURIComponent(term);
      const full = searchResponseSchema.parse((await get('/search?q=' + q + '&limit=8')).json());
      const preview = await get('/search/preview?q=' + q);
      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json()).toEqual({ items: full.items });
    }
  });
  it('uses real Chinese FULLTEXT with exact total and includes accessible archived content', async () => {
    const response = await get('/search?q=' + encodeURIComponent('敏捷') + '&limit=2');
    expect(response.statusCode, response.body).toBe(200);
    const data = searchResponseSchema.parse(response.json<unknown>());
    expect(data.mode).toBe('fulltext');
    expect(data.ngramTokenSize).toBe(2);
    expect(data.total).toBe(16);
    expect(data.items).toHaveLength(2);
    const rest = searchResponseSchema.parse(
      (
        await get(
          '/search?q=' +
            encodeURIComponent('敏捷') +
            '&limit=100&cursor=' +
            data.pageInfo.nextCursor,
        )
      ).json<unknown>(),
    );
    expect(rest.total).toBe(16);
    expect(new Set([...data.items, ...rest.items].map((row) => row.id)).size).toBe(16);
    expect([...data.items, ...rest.items].some((row) => row.project.id === archived)).toBe(true);
    expect([...data.items, ...rest.items].every((row) => row.project.id !== hidden)).toBe(true);
    expect((await get('/search?q=other&cursor=' + data.pageInfo.nextCursor)).statusCode).toBe(400);
  });
  it('limits exact code matches by type and rejects a cursor from another identity', async () => {
    const task = await db.tasks.findFirstOrThrow({
      where: { tenantId, projectId: p1 },
      select: { code: true, id: true },
    });
    const path = '/search?q=' + encodeURIComponent(task.code);
    const exact = searchResponseSchema.parse((await get(path + '&type=task')).json<unknown>());
    expect(exact).toMatchObject({ mode: 'code', total: 1, items: [{ id: task.id }] });
    expect(
      searchResponseSchema.parse((await get(path + '&type=comment')).json<unknown>()),
    ).toMatchObject({ mode: 'code', total: 0, items: [] });
    const search = '/search?q=' + encodeURIComponent('敏捷') + '&limit=1';
    const first = searchResponseSchema.parse((await get(search)).json<unknown>());
    expect(first.pageInfo.nextCursor).not.toBeNull();
    expect((await get(search + '&cursor=' + first.pageInfo.nextCursor, owner)).statusCode).toBe(
      400,
    );
  });

  it('supports single-character LIKE fallback and escapes wildcard input literally', async () => {
    const short = searchResponseSchema.parse(
      (await get('/search?q=' + encodeURIComponent('敏'))).json<unknown>(),
    );
    expect(short.mode).toBe('like');
    expect(short.total).toBe(16);
    const special = searchResponseSchema.parse(
      (await get('/search?q=' + encodeURIComponent('%_'))).json<unknown>(),
    );
    expect(special.mode).toBe('like');
    expect(special.total).toBe(1);
    expect(special.items[0]?.id).toBe(literal);
    for (const [type, total] of [
      ['task', 14],
      ['requirement', 1],
      ['comment', 1],
    ] as const) {
      const filtered = await get('/search?q=' + encodeURIComponent('敏') + '&type=' + type);
      expect(filtered.statusCode, filtered.body).toBe(200);
      expect(searchResponseSchema.parse(filtered.json<unknown>()).total).toBe(total);
    }
    const zero = await get('/search?q=' + encodeURIComponent('🦄'));
    expect(zero.statusCode, zero.body).toBe(200);
    expect(searchResponseSchema.parse(zero.json<unknown>()).total).toBe(0);
    // A legitimate cursor can become empty after a concurrent edit moves the
    // remaining hit ahead of it; total still counts every current match.
    const page = searchResponseSchema.parse(
      (await get('/search?q=' + encodeURIComponent('敏') + '&limit=15')).json<unknown>(),
    );
    if (!page.pageInfo.nextCursor) throw new Error('Expected a second LIKE page');
    const nextUrl =
      '/search?q=' + encodeURIComponent('敏') + '&limit=15&cursor=' + page.pageInfo.nextCursor;
    const tail = searchResponseSchema.parse((await get(nextUrl)).json<unknown>()).items[0];
    if (!tail) throw new Error('Expected the final LIKE hit');
    const updatedAt = new Date(Date.now() + 1000);
    if (tail.type === 'task')
      await db.tasks.update({ where: { id: tail.id }, data: { updatedAt } });
    else if (tail.type === 'requirement')
      await db.requirements.update({ where: { id: tail.id }, data: { updatedAt } });
    else await db.comments.update({ where: { id: tail.id }, data: { updatedAt } });
    const emptyPage = searchResponseSchema.parse((await get(nextUrl)).json<unknown>());
    expect(emptyPage.items).toHaveLength(0);
    expect(emptyPage.total).toBe(16);

    expect(
      searchResponseSchema.parse(
        (await get('/search?q=' + encodeURIComponent("' OR 1=1 --"))).json<unknown>(),
      ).total,
    ).toBe(0);
  });
  it('filters soft-deleted comments and missing sources, with no raw markdown excerpt', async () => {
    const response = await get('/search?q=' + encodeURIComponent('敏捷') + '&type=comment');
    expect(response.statusCode, response.body).toBe(200);
    const data = searchResponseSchema.parse(response.json<unknown>());
    expect(data.total).toBe(1);
    expect(data.items[0]?.documentId).toBe(requirement);
    expect(data.items[0]?.excerpt).not.toContain('**');
    await db.$transaction(async (tx) => {
      await cleanupRequirementSources(tx, { tenantId, id: requirement });
      await tx.requirements.delete({ where: { id: requirement } });
    });
    expect(
      searchResponseSchema.parse(
        (await get('/search?q=' + encodeURIComponent('敏捷') + '&type=comment')).json<unknown>(),
      ).total,
    ).toBe(0);
  });
  it('rechecks project/tenant qualification on every page and does not bypass Owner content access', async () => {
    expect(
      searchResponseSchema.parse(
        (await get('/search?q=' + encodeURIComponent('敏捷'), owner)).json<unknown>(),
      ).total,
    ).toBe(0);
    expect((await get('/workbench', userId, otherTenant)).statusCode).toBe(403);
    for (const path of [
      '/workbench/overview',
      '/workbench/requirements',
      '/workbench/defects',
      '/workbench/recent',
      '/workbench/recent/tasks',
      '/workbench/recent/requirements',
    ])
      expect((await get(path, userId, otherTenant)).statusCode, path).toBe(403);
    const first = searchResponseSchema.parse(
      (await get('/search?q=' + encodeURIComponent('敏捷') + '&limit=1')).json<unknown>(),
    );
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: p1, userId } },
      data: { status: 'removed' },
    });
    const rest = searchResponseSchema.parse(
      (
        await get(
          '/search?q=' + encodeURIComponent('敏捷') + '&cursor=' + first.pageInfo.nextCursor,
        )
      ).json<unknown>(),
    );
    expect(rest.items.every((row) => row.project.id === archived)).toBe(true);
    expect(rest.total).toBe(1);
    expect(
      workbenchResponseSchema.parse((await get('/workbench')).json<unknown>()).allTasksTotal,
    ).toBe(0);
    await db.projectMembers.update({
      where: { projectId_userId: { projectId: p1, userId } },
      data: { status: 'active' },
    });
  });
});

it('pages the remaining assigned requirements and per-group defects', async () => {
  const ids = Array.from({ length: 7 }, () => newId());
  try {
    await db.requirements.createMany({
      data: ids.map((id) => ({
        id,
        tenantId,
        projectId: p1,
        title: '分页需求',
        code: fixtureCode('R'),
        priority: 'P1',
        createdBy: owner,
        assigneeId: userId,
      })),
    });
    await db.defects.createMany({
      data: ids.map((id) => ({
        id,
        tenantId,
        projectId: p1,
        title: '分页缺陷',
        code: fixtureCode('D'),
        createdBy: owner,
        reporterId: owner,
        assigneeId: userId,
        requirementId: ids[0],
      })),
    });
    const first = workbenchRequirementsResponseSchema.parse(
      (await get('/workbench/requirements')).json(),
    );
    const tail = workbenchRequirementsResponseSchema.parse(
      (await get('/workbench/requirements?offset=5')).json(),
    );
    expect(new Set([...first.items, ...tail.items].map((item) => item.id)).size).toBe(first.total);
    const empty = workbenchRequirementsResponseSchema.parse(
      (await get('/workbench/requirements?offset=10')).json(),
    );
    expect(empty.items).toEqual([]);
    expect(empty.total).toBe(first.total);
    const defects = workbenchDefectsResponseSchema.parse(
      (await get('/workbench/defects?offset=5')).json(),
    );
    expect(defects.assigned.count).toBe(7);
    expect(defects.assigned.items).toHaveLength(2);
  } finally {
    await db.defects.deleteMany({ where: { tenantId, id: { in: ids } } });
    await db.requirements.deleteMany({ where: { tenantId, id: { in: ids } } });
  }
});
