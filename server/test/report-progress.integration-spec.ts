import { fixtureCode } from './support/business-code.js';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { reportProgress } from '../src/modules/reports/report-facts.js';
import { newId } from '../src/common/utils/id.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
const range = {
  start: new Date('2026-10-28T00:00:00Z'),
  endExclusive: new Date('2026-10-29T00:00:00Z'),
  statsAsOf: new Date('2026-10-29T00:00:00Z'),
};
describe('weekly requirement/task reopen facts on real MySQL', () => {
  it('counts each legal completed requirement reopen target and retains it in progress facts', async () => {
    for (const target of ['draft', 'confirmed', 'in_progress']) {
      const id = newId();
      await f.db.requirements.create({
        data: {
          code: fixtureCode('R'),
          id,
          tenantId: f.tenantId,
          projectId: f.projectId,
          title: target,
          priority: 'P2',
          status: target,
          createdBy: f.member.userId,
          createdAt: new Date('2026-10-01'),
        },
      });
      await f.db.requirementStatusHistory.createMany({
        data: [
          {
            id: newId(),
            tenantId: f.tenantId,
            requirementId: id,
            fromStatus: null,
            toStatus: 'draft',
            actorId: f.member.userId,
            createdAt: new Date('2026-10-01'),
          },
          {
            id: newId(),
            tenantId: f.tenantId,
            requirementId: id,
            fromStatus: 'draft',
            toStatus: 'done',
            actorId: f.member.userId,
            createdAt: new Date('2026-10-27'),
          },
          {
            id: newId(),
            tenantId: f.tenantId,
            requirementId: id,
            fromStatus: 'done',
            toStatus: target,
            actorId: f.member.userId,
            createdAt: new Date('2026-10-28T01:00:00Z'),
          },
        ],
      });
    }
    const facts = await f.db.$transaction((tx) =>
      reportProgress(tx, f.tenantId, f.projectId, 'requirement', range),
    );
    expect(facts.reopenedCount).toBe(3);
    expect(facts.completedCount).toBe(0);
    expect(facts.items).toHaveLength(3);
    expect(facts.items.every((row) => row.reopenedInPeriod)).toBe(true);
  });
  it('deduplicates repeated task reopen events and keeps canceled-to-todo behavior', async () => {
    const id = newId();
    await f.db.tasks.create({
      data: {
        code: fixtureCode('T'),
        id,
        tenantId: f.tenantId,
        projectId: f.projectId,
        title: 'Task reopen',
        priority: 'P2',
        status: 'todo',
        createdBy: f.member.userId,
        createdAt: new Date('2026-10-01'),
      },
    });
    await f.db.taskStatusHistory.createMany({
      data: [
        {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          taskId: id,
          taskVersion: 0,
          fromStatus: null,
          toStatus: 'todo',
          actorId: f.member.userId,
          metadata: {},
          createdAt: new Date('2026-10-01'),
        },
        ...['done', 'cancelled'].flatMap((fromStatus, i) => [
          {
            id: newId(),
            tenantId: f.tenantId,
            projectId: f.projectId,
            taskId: id,
            taskVersion: i * 2 + 1,
            fromStatus: 'todo',
            toStatus: fromStatus,
            actorId: f.member.userId,
            metadata: {},
            createdAt: new Date('2026-10-28T0' + (i * 2 + 1) + ':00:00Z'),
          },
          {
            id: newId(),
            tenantId: f.tenantId,
            projectId: f.projectId,
            taskId: id,
            taskVersion: i * 2 + 2,
            fromStatus,
            toStatus: 'todo',
            actorId: f.member.userId,
            metadata: {},
            createdAt: new Date('2026-10-28T0' + (i * 2 + 2) + ':00:00Z'),
          },
        ]),
      ],
    });
    const facts = await f.db.$transaction((tx) =>
      reportProgress(tx, f.tenantId, f.projectId, 'task', range),
    );
    expect(facts.reopenedCount).toBe(1);
    expect(facts.items).toHaveLength(1);
    expect(facts.items[0]?.reopenedInPeriod).toBe(true);
  });
});
