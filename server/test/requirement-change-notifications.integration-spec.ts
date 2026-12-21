import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../src/common/utils/id.js';
import { RequirementChangesService } from '../src/modules/requirements/requirement-changes.service.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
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
});
afterAll(async () => {
  await f?.cleanup();
});

function scope(requirementId: string) {
  return { tenantId: f.tenantId, projectId: f.projectId, requirementId };
}
async function create() {
  const response = await f.request(f.member, 'POST', '/requirements', {
    title: '通知与已看隔离验证',
    descriptionMd: '初始业务内容',
    assigneeId: f.leader.userId,
  });
  expect(response.statusCode, response.body).toBe(200);
  return requirementResponse.parse(response.json<unknown>());
}
async function change(id: string, version: number, actor = f.member) {
  const response = await f.request(actor, 'PATCH', `/requirements/${id}`, {
    version,
    title: `更新后的需求 ${version + 1}`,
  });
  expect(response.statusCode, response.body).toBe(200);
}
async function makeDue(id: string) {
  await f.db.$executeRaw`UPDATE requirement_change_notification_buffers
    SET notify_after=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND)
    WHERE requirement_id=${id} AND tenant_id=${f.tenantId}`;
}
async function deliver(id: string, revision: number) {
  const commit = await f.app
    .get(RequirementChangesService)
    .handler()
    .run(
      { ...scope(id), lastRevision: revision },
      { id: newId(), runToken: newId(), signal: AbortSignal.timeout(10000) },
    );
  if (typeof commit !== 'function') throw new Error('Notification must commit transactionally');
  await f.db.$transaction(commit);
}
async function notifications(id: string) {
  return f.db.notifications.findMany({
    where: { tenantId: f.tenantId, documentId: id, type: 'requirement_content_changed' },
    select: { userId: true, bodySnapshot: true },
  });
}

describe('requirement change reads and delayed notifications', () => {
  it('keeps reads personal and monotonic and leaves later revisions visible', async () => {
    const row = await create();
    const service = f.app.get(RequirementChangesService);
    expect((await service.context(f.member, scope(row.id))).changeNotice).toBeNull();
    await change(row.id, 0);
    await service.markRead(f.member, scope(row.id), 1);
    expect((await service.context(f.member, scope(row.id))).changeNotice).toBeNull();
    expect((await service.context(f.leader, scope(row.id))).changeNotice).not.toBeNull();
    await change(row.id, 1);
    const result = await service.markRead(f.member, scope(row.id), 1);
    expect(result.changeNotice).not.toBeNull();
    await service.markRead(f.member, scope(row.id), 0);
    expect(
      (
        await f.db.requirementChangeReads.findUniqueOrThrow({
          where: { requirementId_userId: { requirementId: row.id, userId: f.member.userId } },
        })
      ).lastSeenRevision,
    ).toBe(1);
    expect((await service.context(f.member, scope(row.id))).changeNotice).not.toBeNull();
    await expect(service.markRead(f.member, scope(row.id), 99)).rejects.toThrow();
  });

  it('waits for silence, ignores stale jobs and sends only to deduplicated related recipients', async () => {
    const row = await create();
    const service = f.app.get(RequirementChangesService);
    await f.db.tasks.create({
      data: {
        id: newId(),
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: row.id,
        code: 'CHANGE-T-' + row.id.slice(-8),
        title: '关联通知任务',
        status: 'todo',
        priority: 'P2',
        assigneeId: f.leader.userId,
        createdBy: f.member.userId,
      },
    });
    await change(row.id, 0);
    await service.enqueueDue();
    expect(await f.db.jobs.count({ where: { dedupeKey: `requirement_change:${row.id}:1` } })).toBe(
      0,
    );
    await makeDue(row.id);
    await service.enqueueDue();
    expect(await f.db.jobs.count({ where: { dedupeKey: `requirement_change:${row.id}:1` } })).toBe(
      1,
    );
    await change(row.id, 1);
    await deliver(row.id, 1);
    expect(await notifications(row.id)).toEqual([]);
    expect(
      (
        await f.db.requirementChangeNotificationBuffers.findUniqueOrThrow({
          where: { requirementId: row.id },
        })
      ).lastRevision,
    ).toBe(2);
    await makeDue(row.id);
    await deliver(row.id, 2);
    const delivered = await notifications(row.id);
    expect(delivered.map((entry) => entry.userId)).toEqual([f.leader.userId]);
    expect(delivered[0]?.bodySnapshot).toMatch(
      /^变更时间：.*\(Asia\/Shanghai\) 至 .*\(Asia\/Shanghai\)。/,
    );
    expect(
      await f.db.requirementChangeNotificationBuffers.count({ where: { requirementId: row.id } }),
    ).toBe(0);
    await deliver(row.id, 2);
    expect(await notifications(row.id)).toHaveLength(1);
  });

  it('excludes all actors and members who lose access at delivery', async () => {
    const row = await create();
    await change(row.id, 0, f.member);
    await change(row.id, 1, f.leader);
    await makeDue(row.id);
    await deliver(row.id, 2);
    expect(await notifications(row.id)).toEqual([]);
    const other = await create();
    await change(other.id, 0);
    await f.db.projectMembers.update({
      where: { projectId_userId: { projectId: f.projectId, userId: f.leader.userId } },
      data: { status: 'removed' },
    });
    try {
      await makeDue(other.id);
      await deliver(other.id, 1);
      expect(await notifications(other.id)).toEqual([]);
    } finally {
      await f.db.projectMembers.update({
        where: { projectId_userId: { projectId: f.projectId, userId: f.leader.userId } },
        data: { status: 'active' },
      });
    }
  });

  it('ends an exhausted notification round and allows a later revision to notify normally', async () => {
    const row = await create();
    const service = f.app.get(RequirementChangesService);
    await change(row.id, 0);
    await makeDue(row.id);
    await service.enqueueDue();
    const key = `requirement_change:${row.id}:1`;
    await f.db.jobs.update({ where: { dedupeKey: key }, data: { status: 'failed', attempts: 5 } });
    await service.enqueueDue();
    expect(
      await f.db.requirementChangeNotificationBuffers.count({ where: { requirementId: row.id } }),
    ).toBe(0);
    expect((await f.db.jobs.findUniqueOrThrow({ where: { dedupeKey: key } })).status).toBe(
      'failed',
    );
    await service.enqueueDue();
    expect(await f.db.jobs.count({ where: { dedupeKey: key } })).toBe(1);
    await change(row.id, 1);
    await makeDue(row.id);
    await service.enqueueDue();
    expect(
      await f.db.jobs.count({
        where: { dedupeKey: `requirement_change:${row.id}:2`, status: 'pending' },
      }),
    ).toBe(1);
    await deliver(row.id, 2);
    expect((await notifications(row.id)).map((entry) => entry.userId)).toEqual([f.leader.userId]);
  });

  it('deduplicates a full batch of 200 due revisions across concurrent scanners', async () => {
    const service = f.app.get(RequirementChangesService);
    const ids = Array.from({ length: 200 }, () => newId());
    const keys = ids.map((id) => `requirement_change:${id}:1`);
    const dueAt = new Date('2001-01-01T00:00:00Z');
    try {
      await f.db.requirements.createMany({
        data: ids.map((id, index) => ({
          id,
          tenantId: f.tenantId,
          projectId: f.projectId,
          code: `BATCH-R-${index + 1}`,
          title: '满批通知',
          priority: 'P2',
          createdBy: f.member.userId,
        })),
      });
      await f.db.requirementChangeNotificationBuffers.createMany({
        data: ids.map((requirementId) => ({
          ...scope(requirementId),
          firstRevision: 1,
          lastRevision: 1,
          lastChangedAt: dueAt,
          notifyAfter: dueAt,
          actorIdsJson: [],
        })),
      });
      await Promise.all([service.enqueueDue(), service.enqueueDue()]);
      const jobs = await f.db.jobs.findMany({
        where: { dedupeKey: { in: keys }, status: 'pending' },
        select: { dedupeKey: true },
      });
      expect(jobs.map((row) => row.dedupeKey).sort()).toEqual([...keys].sort());
      expect(
        await f.db.requirementChangeNotificationBuffers.count({
          where: { requirementId: { in: ids } },
        }),
      ).toBe(ids.length);
    } finally {
      await f.db.jobs.deleteMany({ where: { dedupeKey: { in: keys } } });
      await f.db.requirementChangeNotificationBuffers.deleteMany({
        where: { requirementId: { in: ids } },
      });
      await f.db.requirements.deleteMany({ where: { tenantId: f.tenantId, id: { in: ids } } });
    }
  });

  it('batches failed cleanup and pending enqueue without touching other due buffers', async () => {
    const service = f.app.get(RequirementChangesService);
    const seed = async () => {
      const id = newId();
      await f.db.requirements.create({
        data: {
          id,
          tenantId: f.tenantId,
          projectId: f.projectId,
          code: 'R-' + id.replaceAll('-', '').slice(-12),
          title: '批量通知验证',
          priority: 'P2',
          status: 'confirmed',
          createdBy: f.member.userId,
        },
      });
      return { id, key: `requirement_change:${id}:1` };
    };
    const failedA = await seed();
    const failedB = await seed();
    const pendingNew = await seed();
    const pendingExisting = await seed();
    const waiting = await seed();
    const dueAt = new Date(Date.now() - 60_000);
    const items = [failedA, failedB, pendingNew, pendingExisting];
    await f.db.requirementChangeNotificationBuffers.createMany({
      data: items.map((item) => ({
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: item.id,
        firstRevision: 1,
        lastRevision: 1,
        lastChangedAt: new Date(),
        notifyAfter: dueAt,
        actorIdsJson: [],
      })),
    });
    await f.db.requirementChangeNotificationBuffers.create({
      data: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        requirementId: waiting.id,
        firstRevision: 1,
        lastRevision: 1,
        lastChangedAt: new Date(),
        notifyAfter: new Date(Date.now() + 3600_000),
        actorIdsJson: [],
      },
    });
    const farFuture = new Date(Date.now() + 3600_000);
    const job = (dedupeKey: string, status: string, runAt: Date) => ({
      id: newId(),
      type: 'requirement_change_notification',
      payloadJson: {},
      status,
      runAt,
      dedupeKey,
    });
    await f.db.jobs.createMany({
      data: [
        job(failedA.key, 'failed', dueAt),
        job(failedB.key, 'failed', dueAt),
        job(pendingExisting.key, 'pending', farFuture),
      ],
    });
    const keys = [...items, waiting].map((item) => item.key);
    try {
      await Promise.all([service.enqueueDue(), service.enqueueDue()]);
      expect(
        await f.db.jobs.count({
          where: { dedupeKey: { in: [failedA.key, failedB.key] }, status: 'failed' },
        }),
      ).toBe(2);
      expect(
        await f.db.jobs.count({ where: { dedupeKey: pendingNew.key, status: 'pending' } }),
      ).toBe(1);
      const existing = await f.db.jobs.findUniqueOrThrow({
        where: { dedupeKey: pendingExisting.key },
      });
      expect(existing.runAt.getTime()).toBe(farFuture.getTime());
      expect(await f.db.jobs.count({ where: { dedupeKey: waiting.key } })).toBe(0);
      const buffers = await f.db.requirementChangeNotificationBuffers.findMany({
        where: { requirementId: { in: items.concat(waiting).map((item) => item.id) } },
        select: { requirementId: true },
      });
      expect(buffers.map((item) => item.requirementId).sort()).toEqual(
        [pendingNew.id, pendingExisting.id, waiting.id].sort(),
      );
    } finally {
      await f.db.jobs.deleteMany({ where: { dedupeKey: { in: keys } } });
      await f.db.requirementChangeNotificationBuffers.deleteMany({
        where: { requirementId: { in: items.concat(waiting).map((item) => item.id) } },
      });
    }
  });
});
