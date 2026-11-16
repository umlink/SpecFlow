import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { AccessService } from '../src/modules/access/access.service.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';
import { NotificationReadsService } from '../src/modules/notifications/notification-reads.service.js';
import { notificationTypeSchema } from '../src/modules/notifications/notification-event.js';
import { notificationPreferencesSchema } from '../src/modules/notifications/dto/notification-reads.dto.js';
import { qualifiedAssignees } from '../src/modules/work-items/work-item-policy.js';

let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  await f?.cleanup();
});
beforeEach(async () => {
  await f.db.notifications.deleteMany({ where: { tenantId: f.tenantId } });
  await f.db.notificationPreferences.deleteMany({ where: { tenantId: f.tenantId } });
});

it('requires a live session for the same user and permits multiple rows in one refresh family', async () => {
  const auth = f.app.get(AuthService);
  const { accessToken } = await auth.issueAccess(f.member, f.tenantId);
  const original = await f.db.refreshTokens.findFirstOrThrow({
    where: { userId: f.member.userId, familyId: f.member.sessionId },
  });
  const created: string[] = [];
  async function session(userId: string, expiresAt: Date) {
    const id = newId();
    created.push(id);
    await f.db.refreshTokens.create({
      data: {
        id,
        userId,
        familyId: f.member.sessionId,
        userTokenVersion: 0,
        tokenHash: id.replaceAll('-', '').padEnd(64, '0'),
        expiresAt,
      },
    });
  }
  try {
    await f.db.refreshTokens.update({
      where: { id: original.id },
      data: { revokedAt: new Date() },
    });
    await session(f.member.userId, new Date(Date.now() - 60_000));
    await session(f.outsider.userId, new Date(Date.now() + 60_000));
    await expect(auth.authenticate(accessToken)).rejects.toMatchObject({ status: 401 });
    await session(f.member.userId, new Date(Date.now() + 60_000));
    await session(f.member.userId, new Date(Date.now() + 60_000));
    expect(await auth.authenticate(accessToken)).toMatchObject({
      userId: f.member.userId,
      sessionId: f.member.sessionId,
    });
  } finally {
    await f.db.refreshTokens.deleteMany({ where: { id: { in: created } } });
    await f.db.refreshTokens.update({
      where: { id: original.id },
      data: { revokedAt: original.revokedAt },
    });
  }
});

it('preserves preference identities and timestamps across insert and update in one batch', async () => {
  const service = f.app.get(NotificationReadsService);
  const originalId = newId();
  await f.db.notificationPreferences.create({
    data: {
      id: originalId,
      tenantId: f.tenantId,
      userId: f.member.userId,
      type: 'comment',
      enabled: true,
      updatedAt: new Date('2000-01-01'),
    },
  });
  const input = notificationPreferencesSchema.parse(
    Object.fromEntries(notificationTypeSchema.options.map((type) => [type, false])),
  );
  expect(await service.setPreferences(f.member, f.tenantId, input)).toEqual(input);
  const first = await f.db.notificationPreferences.findMany({
    where: { tenantId: f.tenantId, userId: f.member.userId },
    orderBy: { type: 'asc' },
  });
  expect(first).toHaveLength(notificationTypeSchema.options.length);
  expect(first.find((row) => row.type === 'comment')).toMatchObject({
    id: originalId,
    enabled: false,
  });
  expect(first.every((row) => row.updatedAt.getFullYear() > 2000)).toBe(true);
  await service.setPreferences(f.member, f.tenantId, { ...input, comment: true });
  const second = await f.db.notificationPreferences.findMany({
    where: { tenantId: f.tenantId, userId: f.member.userId },
    orderBy: { type: 'asc' },
  });
  expect(second.map((row) => row.id)).toEqual(first.map((row) => row.id));
  expect(second.find((row) => row.type === 'comment')?.enabled).toBe(true);
});

it('qualifies every distinct assignee and preserves case-insensitive UUID matching', async () => {
  const rows = await f.db.$transaction((tx) =>
    qualifiedAssignees(tx, f.tenantId, f.projectId, [
      f.member.userId.toUpperCase(),
      f.member.userId,
    ]),
  );
  expect(rows.map((row) => row.id)).toEqual([f.member.userId]);
  await expect(
    f.db.$transaction((tx) =>
      qualifiedAssignees(tx, f.tenantId, f.projectId, [f.member.userId, f.outsider.userId]),
    ),
  ).rejects.toMatchObject({ status: 400 });
});

it('does not reuse a mismatched source and reads notification preferences after an older RR snapshot', async () => {
  const id = newId();
  await f.db.tasks.create({
    data: {
      id,
      code: fixtureCode('T'),
      tenantId: f.tenantId,
      projectId: f.projectId,
      title: 'Protected source',
      priority: 'P2',
      createdBy: f.leader.userId,
    },
  });
  const notifications = f.app.get(NotificationsService);
  const access = f.app.get(AccessService);
  await f.db.notificationPreferences.create({
    data: {
      id: newId(),
      tenantId: f.tenantId,
      userId: f.member.userId,
      type: 'comment',
      enabled: true,
    },
  });
  const event = {
    eventId: newId(),
    tenantId: f.tenantId,
    projectId: f.projectId,
    type: 'comment' as const,
    documentType: 'task' as const,
    documentId: id,
    title: 'Protected source',
    actorId: f.leader.userId,
    recipientIds: [f.member.userId],
  };
  await f.db.$transaction(async (tx) => {
    const scope = await access.project(f.leader, f.tenantId, f.projectId, { tx, write: true });
    expect(
      await notifications.emit(
        tx,
        { ...event, documentId: newId() },
        { scope, documentType: 'task', documentId: id },
      ),
    ).toBe(0);
  });
  await f.db.$transaction(
    async (tx) => {
      const scope = await access.project(f.leader, f.tenantId, f.projectId, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM tasks WHERE id=${id} FOR UPDATE`;
      await tx.notificationPreferences.findFirstOrThrow({
        where: { tenantId: f.tenantId, userId: f.member.userId, type: 'comment' },
      });
      await f.db.notificationPreferences.update({
        where: {
          tenantId_userId_type: { tenantId: f.tenantId, userId: f.member.userId, type: 'comment' },
        },
        data: { enabled: false },
      });
      expect(
        await notifications.emit(tx, event, { scope, documentType: 'task', documentId: id }),
      ).toBe(0);
    },
    { isolationLevel: 'RepeatableRead' },
  );
  expect(await f.db.notifications.count({ where: { tenantId: f.tenantId } })).toBe(0);
});
