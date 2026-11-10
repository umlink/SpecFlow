import { installEnvelopePayloadReader } from './envelope.js';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../src/app.module.js';
import { setupApp } from '../../src/bootstrap/setup-app.js';
import { AuthService } from '../../src/modules/identity/auth.service.js';
import type { Actor } from '../../src/modules/identity/actor.js';
import { newId } from '../../src/common/utils/id.js';
import { testDatabase } from './database.js';
import { StorageProvider } from '../../src/infrastructure/storage/storage.provider.js';
import { LEGACY_MCP_TRANSPORT } from '../../src/modules/developer-access/mcp.controller.js';

// Real DB fixtures and real AuthGuard. No business service is replaced.
export async function scopedFixture(
  storage?: StorageProvider,
  { legacyMcp = false }: { legacyMcp?: boolean } = {},
) {
  const db = testDatabase(),
    tenantId = newId(),
    projectId = newId(),
    users: string[] = [];
  const builder = Test.createTestingModule({ imports: [AppModule] });
  // Explicit compatibility harness only; default fixtures use the disabled production setting.
  if (legacyMcp) builder.overrideProvider(LEGACY_MCP_TRANSPORT).useValue(true);
  if (storage) builder.overrideProvider(StorageProvider).useValue(storage);
  const module = await builder.compile();
  const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await db.tenants.create({
    data: {
      id: tenantId,
      name: 'Scoped fixture',
      slug: tenantId,
      status: 'active',
      activatedAt: new Date(),
    },
  });
  await db.tenantSettings.create({ data: { tenantId, notificationDefaults: {} } });
  async function actor(role: 'owner' | 'member', joinProject: boolean): Promise<Actor> {
    const id = newId(),
      sessionId = newId();
    users.push(id);
    await db.users.create({
      data: {
        id,
        email: id + '@scoped.test',
        username: id,
        displayName: role,
        passwordHash: 'fixture-no-login',
      },
    });
    await db.refreshTokens.create({
      data: {
        id: newId(),
        userId: id,
        familyId: sessionId,
        tokenHash: id.replaceAll('-', '').padEnd(64, '0'),
        userTokenVersion: 0,
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    await db.tenantMembers.create({
      data: { id: newId(), tenantId, userId: id, role, joinedAt: new Date() },
    });
    if (joinProject)
      await db.projectMembers.create({
        data: {
          id: newId(),
          tenantId,
          projectId,
          userId: id,
          role: role === 'owner' ? 'leader' : 'member',
          joinedAt: new Date(),
        },
      });
    return { userId: id, sessionId, tokenVersion: 0, tenantId, platformRole: 'none' };
  }
  const leader = await actor('owner', false);
  await db.tenants.update({ where: { id: tenantId }, data: { ownerUserId: leader.userId } });
  await db.projects.create({
    data: {
      id: projectId,
      tenantId,
      key: 'SCOPED',
      name: 'Scoped project',
      leaderId: leader.userId,
      createdBy: leader.userId,
    },
  });
  await db.projectMembers.create({
    data: {
      id: newId(),
      tenantId,
      projectId,
      userId: leader.userId,
      role: 'leader',
      joinedAt: new Date(),
    },
  });
  const member = await actor('member', true),
    outsider = await actor('member', false);
  const base = `/api/tenants/${tenantId}/projects/${projectId}`;
  async function request(
    who: Actor,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    payload?: object,
    key = newId(),
  ) {
    const token = await app.get(AuthService).issueAccess(who, who.tenantId);
    return app.inject({
      method,
      url: base + path,
      headers: { authorization: 'Bearer ' + token.accessToken, 'idempotency-key': key },
      ...(payload ? { payload } : {}),
    });
  }
  async function cleanup() {
    await app.close();
    await db.$transaction(
      async (tx) => {
        const where = { tenantId };
        const files = await tx.attachments.findMany({ where, select: { id: true } });
        await tx.jobs.deleteMany({
          where: {
            dedupeKey: {
              in: files.flatMap((row) => [
                'attachment.delete.' + row.id,
                'attachment.temp.' + row.id,
              ]),
            },
          },
        });
        await tx.mentions.deleteMany({ where });
        await tx.comments.deleteMany({ where });
        await tx.notifications.deleteMany({ where });
        await tx.notificationPreferences.deleteMany({ where });
        await tx.auditLogs.deleteMany({ where });
        await tx.idempotencyKeys.deleteMany({ where });
        await tx.aiAttempts.deleteMany({ where });
        await tx.weeklyReports.deleteMany({ where });
        await tx.aiRequests.deleteMany({ where });
        await tx.aiUsageMonthly.deleteMany({ where });
        await tx.aiFeatureConfigs.deleteMany({ where });
        await tx.aiProviders.deleteMany({ where });
        await tx.attachmentReferences.deleteMany({ where });
        await tx.attachments.deleteMany({ where });
        await tx.timeEntries.deleteMany({ where });
        await tx.timeEntryDailyTotals.deleteMany({ where });
        await tx.taskStatusHistory.deleteMany({ where });
        await tx.defectStatusHistories.deleteMany({ where });
        await tx.defects.deleteMany({ where });
        await tx.iterationScopeEvents.deleteMany({ where });
        await tx.tasks.deleteMany({ where: { ...where, parentTaskId: { not: null } } });
        await tx.tasks.deleteMany({ where });
        await tx.requirementStatusHistory.deleteMany({ where });
        await tx.testCaseClarifications.deleteMany({ where });
        await tx.testRunItems.deleteMany({ where });
        await tx.testRuns.deleteMany({ where });
        await tx.testCases.deleteMany({ where });
        await tx.testBasisSnapshots.updateMany({ where, data: { parentBasisId: null } });
        await tx.testBasisSnapshots.deleteMany({ where });
        await tx.requirements.deleteMany({ where });
        await tx.iterationCloseSnapshots.deleteMany({ where });
        await tx.iterations.deleteMany({ where });
        await tx.projectMemberPeriods.deleteMany({ where });
        await tx.projectMembers.deleteMany({ where });
        await tx.projects.deleteMany({ where });
        await tx.invitations.deleteMany({ where });
        await tx.tenantMembers.deleteMany({ where });
        await tx.tenantSettings.deleteMany({ where });
        await tx.tenants.delete({ where: { id: tenantId } });
      },
      { timeout: 30000 },
    );
    await db.refreshTokens.deleteMany({ where: { userId: { in: users } } });
    await db.users.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  }
  return { db, app, tenantId, projectId, leader, member, outsider, request, cleanup };
}
export type ScopedFixture = Awaited<ReturnType<typeof scopedFixture>>;
