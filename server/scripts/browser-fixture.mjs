import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { randomBytes, createHash } from 'node:crypto';
import { mkdtemp, chmod, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { v7 } from 'uuid';
import { z } from 'zod';

// This process serves only its own browser fixture in a dedicated test database.
const value = process.env.TEST_DATABASE_URL;
if (
  !value ||
  new URL(value).protocol !== 'mysql:' ||
  !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(value).pathname)
)
  throw new Error('Dedicated TEST_DATABASE_URL required.');
const port = z.coerce
  .number()
  .pipe(z.union([z.literal(3001), z.literal(3100)]))
  .parse(process.env.BROWSER_FIXTURE_PORT ?? 3001);
const origin = 'http://127.0.0.1:5173';
process.env.DATABASE_URL = value;
process.env.NODE_ENV = 'test';
process.env.HOST = '127.0.0.1';
process.env.PORT = String(port);
process.env.APP_ORIGIN = origin;
process.env.LOG_LEVEL = 'silent';
process.env.TRUST_PROXY_CIDRS = '[]';
process.env.JWT_ACCESS_SECRET = randomBytes(48).toString('base64url');
process.env.CSRF_SECRET = randomBytes(48).toString('base64url');
for (const key of Object.keys(process.env))
  if (key.startsWith('QINIU_') || key.startsWith('AI_') || key.startsWith('PLATFORM_ADMIN_'))
    delete process.env[key];
const directory = await mkdtemp(join(tmpdir(), 'krflow-browser-'));
await chmod(directory, 0o700);
// ConfigModule must not discover the shared server/.env when it is imported.
process.chdir(directory);
const manifestPath = join(directory, 'fixture.json');
const id = v7(),
  userId = v7(),
  tenantIds = [v7(), v7(), v7()];
const email = 'browser-' + id + '@browser.test',
  username = 'browser-' + id;
const password = 'Browser-' + randomBytes(24).toString('base64url');
const db = new PrismaClient({ datasourceUrl: value });
let app,
  stopping = false,
  startupCompleted = false,
  stopRequested = false;
const tenants = [];
await writeFile(
  manifestPath,
  JSON.stringify(
    {
      version: 1,
      ready: false,
      processId: process.pid,
      fixtureId: id,
      userId,
      tenantIds,
      identifier: email,
      username,
      password,
    },
    null,
    2,
  ) + '\n',
  { mode: 0o600, flag: 'wx' },
);
const cleanup = async () => {
  if (stopping) return;
  stopping = true;
  if (app) await app.close();
  const existing = await db.tenants.findMany({
    where: { id: { in: tenantIds } },
    select: { id: true, slug: true },
  });
  if (existing.some((t) => t.slug !== 'browser-' + t.id))
    throw new Error('Fixture marker changed; refusing cleanup.');
  const user = await db.users.findUnique({ where: { id: userId }, select: { email: true } });
  if (user && user.email !== email)
    throw new Error('Fixture user marker changed; refusing cleanup.');
  await db.$transaction(
    async (tx) => {
      const where = { tenantId: { in: tenantIds } };
      await tx.mentions.deleteMany({ where });
      await tx.comments.deleteMany({ where });
      await tx.notifications.deleteMany({ where });
      await tx.notificationPreferences.deleteMany({ where });
      await tx.auditLogs.deleteMany({ where: { OR: [where, { actorUserId: userId }] } });
      await tx.idempotencyKeys.deleteMany({ where });
      await tx.timeEntries.deleteMany({ where });
      await tx.timeEntryDailyTotals.deleteMany({ where });
      await tx.taskStatusHistory.deleteMany({ where });
      await tx.iterationScopeEvents.deleteMany({ where });
      await tx.attachmentReferences.deleteMany({ where });
      await tx.attachments.deleteMany({ where });
      await tx.tasks.deleteMany({ where });
      await tx.requirementStatusHistory.deleteMany({ where });
      await tx.requirements.deleteMany({ where });
      await tx.iterationCloseSnapshots.deleteMany({ where });
      await tx.iterations.deleteMany({ where });
      await tx.projectMemberPeriods.deleteMany({ where });
      await tx.projectMembers.deleteMany({ where });
      await tx.projects.deleteMany({ where });
      await tx.invitations.deleteMany({ where });
      await tx.tenantSettings.deleteMany({ where });
      await tx.tenantMembers.deleteMany({ where });
      await tx.tenants.deleteMany({ where: { id: { in: tenantIds } } });
      await tx.refreshTokens.deleteMany({ where: { userId } });
      await tx.passwordResetTokens.deleteMany({ where: { userId } });
      await tx.authRateLimits.deleteMany({
        where: {
          scope: 'identity',
          keyHash: {
            in: [email, username].map((identifier) =>
              createHash('sha256')
                .update('identity:' + identifier)
                .digest('hex'),
            ),
          },
        },
      });
      await tx.users.deleteMany({ where: { id: userId } });
    },
    { maxWait: 5000, timeout: 15000 },
  );
  const remaining = {
    tenants: await db.tenants.count({ where: { id: { in: tenantIds } } }),
    users: await db.users.count({ where: { id: userId } }),
    tasks: await db.tasks.count({ where: { tenantId: { in: tenantIds } } }),
    sessions: await db.refreshTokens.count({ where: { userId } }),
  };
  if (Object.values(remaining).some((n) => n !== 0))
    throw new Error('Fixture cleanup has residuals.');
  await db.$disconnect();
  await rm(directory, { recursive: true, force: true });
  process.stdout.write(JSON.stringify({ event: 'browser-fixture-cleaned', remaining }) + '\n');
};
const stop = async () => {
  try {
    await cleanup();
  } catch {
    process.stderr.write('Browser fixture cleanup failed; inspect its private manifest.\n');
    await db.$disconnect();
    process.exitCode = 1;
  }
};
process.once('SIGTERM', () => {
  if (startupCompleted) void stop();
  else stopRequested = true;
});
process.once('SIGINT', () => {
  if (startupCompleted) void stop();
  else stopRequested = true;
});
try {
  const { AppModule } = await import('../dist/app.module.js');
  const { setupApp } = await import('../dist/bootstrap/setup-app.js');
  const { AuthService } = await import('../dist/modules/identity/auth.service.js');
  const { todayIn, calendarDate } = await import('../dist/common/utils/calendar.js');
  const { nextBusinessCode } = await import('../dist/modules/work-items/business-code.js');
  app = await NestFactory.create(AppModule, new FastifyAdapter(), { logger: false });
  await setupApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await db.users.create({
    data: {
      id: userId,
      email,
      username,
      displayName: '陈禾 · 浏览器验收',
      passwordHash: await app.get(AuthService).hashPassword(password),
    },
  });
  const labels = ['北辰产品组', '青屿工作室', '暂不可用组织'];
  const today = todayIn('Asia/Shanghai');
  const date = (offset) => {
    const result = calendarDate(today);
    result.setUTCDate(result.getUTCDate() + offset);
    return result;
  };
  for (let index = 0; index < tenantIds.length; index++) {
    const tenantId = tenantIds[index];
    await db.tenants.create({
      data: {
        id: tenantId,
        name: labels[index],
        slug: 'browser-' + tenantId,
        status: index === 2 ? 'disabled' : 'active',
        ownerUserId: userId,
        activatedAt: new Date(),
      },
    });
    await db.tenantSettings.create({
      data: { tenantId, timezone: 'Asia/Shanghai', notificationDefaults: {} },
    });
    await db.tenantMembers.create({
      data: { id: v7(), tenantId, userId, role: 'owner', status: 'active', joinedAt: new Date() },
    });
    const record = {
      id: tenantId,
      name: labels[index],
      status: index === 2 ? 'disabled' : 'active',
    };
    tenants.push(record);
    if (index === 2) continue;
    const projectId = v7();
    record.projectId = projectId;
    await db.projects.create({
      data: {
        id: projectId,
        tenantId,
        key: 'WEB' + index,
        name: index === 0 ? '星河协作平台' : '海岸研究项目',
        leaderId: userId,
        createdBy: userId,
      },
    });
    await db.projectMembers.create({
      data: {
        id: v7(),
        tenantId,
        projectId,
        userId,
        role: 'leader',
        joinedAt: new Date(Date.now() - 86400000),
      },
    });
    await db.projectMemberPeriods.create({
      data: { id: v7(), tenantId, projectId, userId, joinedAt: new Date(Date.now() - 86400000) },
    });
    const requirementId = v7();
    await db.$transaction(async (tx) =>
      tx.requirements.create({
        data: {
          id: requirementId,
          code: await nextBusinessCode(tx, tenantId, projectId, 'R'),
          tenantId,
          projectId,
          title: index === 0 ? '梳理协作工作台验收规则' : '青屿独有需求',
          priority: 'P2',
          status: 'confirmed',
          assigneeId: userId,
          createdBy: userId,
        },
      }),
    );
    const tasks = [
      { name: '逾期任务', offset: -1, status: 'in_progress' },
      { name: '今日待办', offset: 0, status: 'todo' },
      { name: '本周计划', offset: 3, status: 'blocked' },
      { name: '未设截止日期', offset: null, status: 'todo' },
      { name: '远期任务', offset: 30, status: 'todo' },
      { name: '已完成任务', offset: -1, status: 'done' },
    ];
    let todayTaskId;
    for (const task of tasks) {
      const taskId = v7();
      if (task.offset === 0) todayTaskId = taskId;
      await db.$transaction(async (tx) =>
        tx.tasks.create({
          data: {
            id: taskId,
            code: await nextBusinessCode(tx, tenantId, projectId, 'T'),
            tenantId,
            projectId,
            title: (index === 0 ? '星河 · ' : '青屿独有 · ') + task.name,
            priority: 'P2',
            status: task.status,
            blockedReason: task.status === 'blocked' ? '等待外部确认' : null,
            assigneeId: userId,
            createdBy: userId,
            estimateHours: '4.00',
            dueDate: task.offset === null ? null : date(task.offset),
          },
        }),
      );
    }
    if (!todayTaskId) throw new Error('Today task missing.');
    record.todayTaskId = todayTaskId;
    await db.timeEntries.create({
      data: {
        id: v7(),
        tenantId,
        projectId,
        userId,
        taskId: todayTaskId,
        workDate: calendarDate(today),
        hours: '0.50',
        note: '浏览器验收工时',
        createdBy: userId,
        updatedBy: userId,
      },
    });
    await db.timeEntryDailyTotals.create({
      data: { tenantId, userId, workDate: calendarDate(today), totalHours: '0.50' },
    });
  }
  await writeFile(
    manifestPath,
    JSON.stringify(
      {
        version: 1,
        ready: true,
        processId: process.pid,
        apiBaseUrl: 'http://127.0.0.1:' + port,
        webOrigin: origin,
        fixtureId: id,
        userId,
        identifier: email,
        username,
        password,
        tenants,
      },
      null,
      2,
    ) + '\n',
    { mode: 0o600, flag: 'w' },
  );
  await app.listen(port, '127.0.0.1');
  startupCompleted = true;
  if (stopRequested) await stop();
  else
    process.stdout.write(
      JSON.stringify({ event: 'browser-fixture-ready', manifestPath, port }) + '\n',
    );
} catch {
  process.stderr.write('Browser fixture startup failed.\n');
  await stop();
  process.exitCode = 1;
}
