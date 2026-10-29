import { fixtureCode } from './support/business-code.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import type { NotificationEvent } from '../src/modules/notifications/notification-event.js';
import { newId } from '../src/common/utils/id.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const notifications = new NotificationsService();
const tenantId = newId(),
  projectId = newId(),
  taskId = newId(),
  reportId = newId(),
  aiRequestId = newId();
const actorId = newId(),
  memberA = newId(),
  memberB = newId(),
  nonmemberOwner = newId();
const users = [actorId, memberA, memberB, nonmemberOwner];
function event(extra: Partial<NotificationEvent> = {}): NotificationEvent {
  return {
    eventId: newId(),
    tenantId,
    projectId,
    type: 'comment',
    documentType: 'task',
    documentId: taskId,
    title: 'A real task event',
    actorId,
    recipientIds: [memberA, memberB],
    ...extra,
  };
}
beforeAll(async () => {
  for (const userId of users)
    await db.users.create({
      data: {
        id: userId,
        email: userId + '@notifications.test',
        username: userId,
        passwordHash: 'unused-test-fixture',
        displayName: 'Notification test',
      },
    });
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Notification tests',
      slug: tenantId,
      status: 'active',
      ownerUserId: nonmemberOwner,
      activatedAt: new Date(),
    },
  });
  await db.tenantSettings.create({
    data: { tenantId, workdays: [1, 2, 3, 4, 5], notificationDefaults: {} },
  });
  for (const userId of users)
    await db.tenantMembers.create({
      data: {
        id: newId(),
        tenantId,
        userId,
        role: userId === nonmemberOwner ? 'owner' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  await db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'NOTIFY',
      name: 'Notifications',
      leaderId: actorId,
      createdBy: actorId,
    },
  });
  for (const userId of [actorId, memberA, memberB])
    await db.projectMembers.create({
      data: {
        id: newId(),
        tenantId,
        projectId,
        userId,
        role: userId === actorId ? 'leader' : 'member',
        status: 'active',
        joinedAt: new Date(),
      },
    });
  await db.tasks.create({
    data: {
      code: fixtureCode('T'),
      id: taskId,
      tenantId,
      projectId,
      title: 'Original',
      priority: 'P1',
      assigneeId: memberA,
      createdBy: actorId,
    },
  });
  await db.aiRequests.create({
    data: {
      id: aiRequestId,
      tenantId,
      userId: actorId,
      projectId,
      feature: 'weekly_report',
      requestKey: newId(),
      requestParamsJson: {},
      requestMonth: '2026-10',
      status: 'success',
      inputHash: '0'.repeat(64),
      deadlineAt: new Date(),
    },
  });
  await db.weeklyReports.create({
    data: {
      id: reportId,
      tenantId,
      projectId,
      periodStart: new Date('2026-10-26'),
      periodEnd: new Date('2026-10-28'),
      contentMd: 'Report',
      statsJson: {},
      aiRequestId,
      generatedBy: actorId,
      generatedAt: new Date(),
    },
  });
});
afterEach(async () => {
  await db.notifications.deleteMany({ where: { tenantId } });
  await db.notificationPreferences.deleteMany({ where: { tenantId } });
  await db.tenantSettings.update({ where: { tenantId }, data: { notificationDefaults: {} } });
  await db.tenantMembers.updateMany({ where: { tenantId }, data: { status: 'active' } });
  await db.projectMembers.updateMany({ where: { projectId }, data: { status: 'active' } });
  await db.users.updateMany({ where: { id: { in: users } }, data: { status: 'active' } });
  await db.projects.update({ where: { id: projectId }, data: { status: 'active' } });
});
afterAll(async () => {
  await db.notifications.deleteMany({ where: { tenantId } });
  await db.notificationPreferences.deleteMany({ where: { tenantId } });
  await db.weeklyReports.deleteMany({ where: { projectId } });
  await db.aiRequests.deleteMany({ where: { projectId } });
  await db.tasks.deleteMany({ where: { projectId } });
  await db.projectMembers.deleteMany({ where: { projectId } });
  await db.projects.deleteMany({ where: { id: projectId } });
  await db.tenantSettings.deleteMany({ where: { tenantId } });
  await db.tenantMembers.deleteMany({ where: { tenantId } });
  await db.tenants.deleteMany({ where: { id: tenantId } });
  await db.users.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe('transactional notification receiver rules on MySQL', () => {
  it('deduplicates recipients, excludes actor and refuses an Owner without project access', async () => {
    const count = await db.$transaction((tx) =>
      notifications.emit(tx, event({ recipientIds: [actorId, memberA, memberA, nonmemberOwner] })),
    );
    expect(count).toBe(1);
    expect(
      (await db.notifications.findMany({ where: { tenantId } })).map((row) => row.userId),
    ).toEqual([memberA]);
  });
  it('filters removed project members, disabled tenant members and disabled accounts', async () => {
    await db.projectMembers.update({
      where: { projectId_userId: { projectId, userId: memberB } },
      data: { status: 'removed' },
    });
    expect(await db.$transaction((tx) => notifications.emit(tx, event()))).toBe(1);
    await db.notifications.deleteMany({ where: { tenantId } });
    await db.tenantMembers.update({
      where: { tenantId_userId: { tenantId, userId: memberA } },
      data: { status: 'disabled' },
    });
    expect(await db.$transaction((tx) => notifications.emit(tx, event()))).toBe(0);
    await db.tenantMembers.update({
      where: { tenantId_userId: { tenantId, userId: memberA } },
      data: { status: 'active' },
    });
    await db.users.update({ where: { id: memberA }, data: { status: 'disabled' } });
    expect(await db.$transaction((tx) => notifications.emit(tx, event()))).toBe(0);
  });
  it('uses mention preference without falling back to comment; personal overrides organization', async () => {
    await db.tenantSettings.update({
      where: { tenantId },
      data: { notificationDefaults: { mention: false, comment: true } },
    });
    await db.notificationPreferences.createMany({
      data: [
        { id: newId(), tenantId, userId: memberA, type: 'mention', enabled: false },
        { id: newId(), tenantId, userId: memberB, type: 'mention', enabled: true },
      ],
    });
    expect(
      await db.$transaction((tx) =>
        notifications.emit(tx, event({ mentionIds: [memberA, memberB] })),
      ),
    ).toBe(1);
    const rows = await db.notifications.findMany({ where: { tenantId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.type).toBe('mention');
    expect(rows[0]?.userId).toBe(memberB);
  });
  it('uses organization default only for unsaved preferences and never alters saved values', async () => {
    await db.tenantSettings.update({
      where: { tenantId },
      data: { notificationDefaults: { comment: false } },
    });
    await db.notificationPreferences.create({
      data: { id: newId(), tenantId, userId: memberA, type: 'comment', enabled: true },
    });
    expect(await db.$transaction((tx) => notifications.emit(tx, event()))).toBe(1);
    expect(await db.notificationPreferences.findMany({ where: { tenantId } })).toHaveLength(1);
  });
  it('commits a real source change with its notifications and rolls both back on failure', async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.tasks.update({ where: { id: taskId }, data: { title: 'Must roll back' } });
        await notifications.emit(tx, event());
        throw new Error('intentional rollback');
      }),
    ).rejects.toThrow('intentional rollback');
    expect(await db.notifications.count({ where: { tenantId } })).toBe(0);
    expect((await db.tasks.findUniqueOrThrow({ where: { id: taskId } })).title).toBe('Original');
    const e = event();
    await db.$transaction(async (tx) => {
      await tx.tasks.update({ where: { id: taskId }, data: { title: 'Committed' } });
      expect(await notifications.emit(tx, e)).toBe(2);
      expect(await notifications.emit(tx, e)).toBe(0);
    });
    expect(await db.notifications.count({ where: { tenantId } })).toBe(2);
    await db.tasks.update({ where: { id: taskId }, data: { title: 'Original' } });
  });
  it('does not emit for archived projects, missing documents or wrong source scope', async () => {
    expect(
      await db.$transaction((tx) => notifications.emit(tx, event({ documentId: newId() }))),
    ).toBe(0);
    await db.projects.update({ where: { id: projectId }, data: { status: 'archived' } });
    expect(await db.$transaction((tx) => notifications.emit(tx, event()))).toBe(0);
  });
  it('notifies only the weekly report author even when that author is the actor', async () => {
    expect(
      await db.$transaction((tx) =>
        notifications.emit(
          tx,
          event({
            type: 'weekly_report',
            documentType: 'weekly_report',
            documentId: reportId,
            recipientIds: [actorId, memberA, memberB],
          }),
        ),
      ),
    ).toBe(1);
    expect(
      (await db.notifications.findMany({ where: { tenantId } })).map((row) => row.userId),
    ).toEqual([actorId]);
  });
  it('restricts due reminders to the current active task assignee', async () => {
    expect(
      await db.$transaction((tx) =>
        notifications.emit(
          tx,
          event({ type: 'due_reminder', actorId: null, recipientIds: [memberA, memberB] }),
        ),
      ),
    ).toBe(1);
    expect(
      (await db.notifications.findMany({ where: { tenantId } })).map((row) => row.userId),
    ).toEqual([memberA]);
    await db.tasks.update({ where: { id: taskId }, data: { status: 'done' } });
    try {
      expect(
        await db.$transaction((tx) =>
          notifications.emit(tx, event({ type: 'due_reminder', actorId: null })),
        ),
      ).toBe(0);
    } finally {
      await db.tasks.update({ where: { id: taskId }, data: { status: 'todo' } });
    }
  });
});
