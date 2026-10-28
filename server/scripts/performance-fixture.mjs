import { PrismaClient } from '@prisma/client';
import { v7 } from 'uuid';
import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

// This command handles only the synthetic fixture identified by its own evidence.
// Never accepts a database URL or tenant ID as a command-line argument.
const command = process.argv[2];
if (!['restore', 'inspect', 'cleanup', 'rewind-close'].includes(command))
  throw new Error('Use restore, inspect, cleanup or rewind-close.');
const url = process.env.TEST_DATABASE_URL;
if (!url || !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(url).pathname))
  throw new Error('Dedicated test database required.');
const evidencePath = new URL(
  '../../.project-flow/evidence/performance-baseline.json',
  import.meta.url,
);
const statusPath = new URL(
  '../../.project-flow/evidence/performance-fixture-status.json',
  import.meta.url,
);
const baseline = JSON.parse(await readFile(evidencePath, 'utf8'));
const { tenantId } = z
  .object({
    tenantId: z.uuidv7(),
    seed: z.object({ tasks: z.literal(200000), timeEntries: z.literal(1000000) }),
  })
  .parse(baseline);
const db = new PrismaClient({ datasourceUrl: url });
const writeStatus = (status) =>
  writeFile(
    statusPath,
    JSON.stringify({ tenantId, at: new Date().toISOString(), ...status }, null, 2) + '\n',
  );
try {
  const tenant = await db.tenants.findUnique({ where: { id: tenantId } });
  if (!tenant) throw new Error('Fixture tenant does not exist.');
  const expectedName = 'PERFORMANCE ' + tenantId;
  if (command === 'restore') {
    if (
      (await db.tasks.count({ where: { tenantId } })) !== 200000 ||
      (await db.tasks.count({
        where: { tenantId, descriptionMd: 'Synthetic non-sensitive performance text' },
      })) !== 200000 ||
      (await db.projects.count({
        where: { tenantId, name: { startsWith: 'Synthetic project ' } },
      })) !== 149
    )
      throw new Error('Synthetic fixture markers do not match.');
    await db.tenants.update({ where: { id: tenantId }, data: { name: expectedName } });
    const tasks = await db.tasks.findMany({
      where: { tenantId },
      select: { id: true, projectId: true, assigneeId: true },
      orderBy: { id: 'asc' },
    });
    const rows =
      await db.$queryRaw`SELECT task_id AS taskId,DATE_FORMAT(work_date,'%Y-%m-%d') AS day,COUNT(*) AS count FROM time_entries WHERE tenant_id=${tenantId} GROUP BY task_id,work_date`;
    const remaining = new Map(rows.map((row) => [row.taskId + ':' + row.day, Number(row.count)]));
    const before = await db.timeEntries.count({ where: { tenantId } });
    await writeStatus({ phase: 'restoring', entriesBefore: before, desiredEntries: 1000000 });
    let pending = [],
      restored = 0;
    for (let i = 0; i < 1000000; i++) {
      const task = tasks[i % tasks.length];
      if (!task?.assigneeId) throw new Error('Missing synthetic task assignee.');
      const workDate = new Date(Date.UTC(2025, 9, 1) + (Math.floor(i / 300) % 300) * 86400000);
      const key = task.id + ':' + workDate.toISOString().slice(0, 10),
        present = remaining.get(key) ?? 0;
      if (present > 0) {
        remaining.set(key, present - 1);
        continue;
      }
      pending.push({
        id: v7(),
        tenantId,
        projectId: task.projectId,
        taskId: task.id,
        userId: task.assigneeId,
        workDate,
        hours: '0.50',
        note: null,
        createdBy: tenant.ownerUserId,
        updatedBy: tenant.ownerUserId,
        createdAt: workDate,
      });
      if (pending.length === 2000) {
        await db.timeEntries.createMany({ data: pending });
        restored += pending.length;
        pending = [];
        if (restored % 100000 === 0) {
          console.log('Restored entries', restored);
          await writeStatus({ phase: 'restoring', entriesBefore: before, restored });
        }
      }
    }
    if (pending.length) {
      await db.timeEntries.createMany({ data: pending });
      restored += pending.length;
    }
    if ([...remaining.values()].some((value) => value !== 0))
      throw new Error('Unexpected fixture multiplicities.');
    const total = await db.timeEntries.count({ where: { tenantId } });
    if (total !== 1000000) throw new Error('Restored entry count differs.');
    await writeStatus({
      phase: 'retained-for-optimization',
      entries: total,
      restored,
      cleanupCommand: 'node --env-file=.env.test scripts/performance-fixture.mjs cleanup',
    });
    console.log(JSON.stringify({ tenantId, restored, entries: total }));
  } else if (command === 'rewind-close') {
    if (tenant.name !== expectedName || !tenant.ownerUserId)
      throw new Error('Synthetic fixture marker missing.');
    const gate = JSON.parse(
      await readFile(
        new URL('performance-iteration-close-before-snapshot-select.json', statusPath),
        'utf8',
      ),
    );
    const original = gate.results?.[0];
    if (
      gate.closeTransactionBudgetMs !== 30000 ||
      original?.atomicVerified !== true ||
      original.followUpsVerified !== true
    )
      throw new Error('Verified original close evidence required.');
    const iterationId = z.uuidv7().parse(original.after.current.id);
    const snapshotId = await db.$transaction(
      async (tx) => {
        const [initial] =
          await tx.$queryRaw`SELECT id,project_id AS projectId FROM iterations WHERE id=${iterationId} AND tenant_id=${tenantId}`;
        if (!initial) throw new Error('Fixture iteration missing.');
        await tx.$queryRaw`SELECT id FROM projects WHERE id=${initial.projectId} AND tenant_id=${tenantId} FOR UPDATE`;
        const [iteration] =
          await tx.$queryRaw`SELECT status,version,name FROM iterations WHERE id=${iterationId} AND tenant_id=${tenantId} FOR UPDATE`;
        if (
          iteration?.status !== 'completed' ||
          Number(iteration.version) !== 1 ||
          iteration.name !== 'Dense baseline iteration'
        )
          throw new Error('Unexpected completed iteration state.');
        const [tasks] =
          await tx.$queryRaw`SELECT COUNT(*) AS count,SUM(has_close_snapshot) AS frozen,MIN(version) AS minVersion,MAX(version) AS maxVersion,SUM((status IN ('todo','in_progress','blocked') AND iteration_id IS NULL) OR (status IN ('done','cancelled') AND iteration_id=${iterationId})) AS valid FROM tasks WHERE tenant_id=${tenantId} AND project_id=${initial.projectId}`;
        if (
          Number(tasks?.count) !== 40000 ||
          Number(tasks.frozen) !== 40000 ||
          Number(tasks.minVersion) !== 1 ||
          Number(tasks.maxVersion) !== 1 ||
          Number(tasks.valid) !== 40000
        )
          throw new Error('Unexpected closed task state.');
        const snapshots =
          await tx.$queryRaw`SELECT id,close_seq AS seq,closed_by AS closedBy,JSON_LENGTH(snapshot_json,'$.tasks') AS taskCount FROM iteration_close_snapshots WHERE tenant_id=${tenantId} AND iteration_id=${iterationId} FOR UPDATE`;
        const snapshot = snapshots[0];
        if (
          snapshots.length !== 1 ||
          Number(snapshot.seq) !== 1 ||
          snapshot.closedBy !== tenant.ownerUserId ||
          Number(snapshot.taskCount) !== 40000
        )
          throw new Error('Unexpected snapshot state.');
        const [events] =
          await tx.$queryRaw`SELECT COUNT(*) AS count,SUM(event_type='carried_over' AND actor_id=${tenant.ownerUserId} AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.closeSnapshotId'))=${snapshot.id}) AS carried FROM iteration_scope_events WHERE tenant_id=${tenantId} AND iteration_id=${iterationId}`;
        if (Number(events?.count) !== 64000 || Number(events.carried) !== 24000)
          throw new Error('Unexpected scope events.');
        const audits =
          await tx.$queryRaw`SELECT id FROM audit_logs WHERE tenant_id=${tenantId} AND actor_user_id=${tenant.ownerUserId} AND action='iteration.close' AND object_id=${iterationId} AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.closeSnapshotId'))=${snapshot.id} FOR UPDATE`;
        const keys =
          await tx.$queryRaw`SELECT id FROM idempotency_keys WHERE tenant_id=${tenantId} AND user_id=${tenant.ownerUserId} AND scope='iteration.close' AND status='success' AND JSON_UNQUOTE(JSON_EXTRACT(response_json,'$.closeSnapshotId'))=${snapshot.id} AND JSON_UNQUOTE(JSON_EXTRACT(response_json,'$.id'))=${iterationId} FOR UPDATE`;
        if (audits.length !== 1 || keys.length !== 1)
          throw new Error('Unexpected close audit/idempotency records.');
        const carried =
          await tx.$executeRaw`DELETE FROM iteration_scope_events WHERE tenant_id=${tenantId} AND iteration_id=${iterationId} AND event_type='carried_over' AND actor_id=${tenant.ownerUserId} AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.closeSnapshotId'))=${snapshot.id}`;
        if (carried !== 24000) throw new Error('Carry delete count differs.');
        await tx.auditLogs.delete({ where: { id: audits[0].id, tenantId } });
        await tx.idempotencyKeys.delete({ where: { id: keys[0].id, tenantId } });
        await tx.iterationCloseSnapshots.delete({
          where: { id: snapshot.id, tenantId },
          select: { id: true },
        });
        const changed =
          await tx.$executeRaw`UPDATE tasks SET iteration_id=${iterationId},version=0,has_close_snapshot=FALSE WHERE tenant_id=${tenantId} AND project_id=${initial.projectId} AND version=1 AND has_close_snapshot=TRUE`;
        if (changed !== 40000) throw new Error('Task rewind count differs.');
        await tx.iterations.update({
          where: { id: iterationId, tenantId, version: 1 },
          data: { status: 'active', version: 0, actualEndedAt: null },
        });
        return snapshot.id;
      },
      { maxWait: 200, timeout: 30000, isolationLevel: 'RepeatableRead' },
    );
    await writeStatus({
      phase: 'retained-after-guarded-close-rewind',
      iterationId,
      removedSnapshotId: snapshotId,
      originalScopeEvents: 40000,
      taskStatusHistoryUntouched: true,
      timeEntriesUntouched: true,
    });
    console.log(
      JSON.stringify({
        phase: 'rewound',
        iterationId,
        removedSnapshotId: snapshotId,
        tasks: 40000,
        removedCarryEvents: 24000,
      }),
    );
  } else if (command === 'cleanup') {
    if (tenant.name !== expectedName) throw new Error('Fixture retention marker missing.');
    const members = await db.tenantMembers.findMany({
      where: { tenantId },
      select: { userId: true, userIdRelation: { select: { email: true } } },
    });
    if (
      members.some((member) => !/@(?:scoped|performance)\.test$/.test(member.userIdRelation.email))
    )
      throw new Error('Unexpected fixture user.');
    const userIds = members.map((member) => member.userId);
    if (
      await db.tenantMembers.count({
        where: { userId: { in: userIds }, tenantId: { not: tenantId } },
      })
    )
      throw new Error('A fixture user has another tenant membership.');
    await writeStatus({ phase: 'cleaning' });
    let count;
    do {
      count =
        await db.$executeRaw`DELETE FROM time_entries WHERE tenant_id=${tenantId} LIMIT 10000`;
    } while (count);
    do {
      count =
        await db.$executeRaw`DELETE FROM task_status_history WHERE tenant_id=${tenantId} LIMIT 10000`;
    } while (count);
    do {
      count =
        await db.$executeRaw`DELETE FROM iteration_scope_events WHERE tenant_id=${tenantId} LIMIT 10000`;
    } while (count);
    do {
      count = await db.$executeRaw`DELETE FROM tasks WHERE tenant_id=${tenantId} LIMIT 10000`;
    } while (count);
    const where = { tenantId };
    await db.mentions.deleteMany({ where });
    await db.comments.deleteMany({ where });
    await db.notifications.deleteMany({ where });
    await db.notificationPreferences.deleteMany({ where });
    await db.auditLogs.deleteMany({ where });
    await db.idempotencyKeys.deleteMany({ where });
    await db.aiAttempts.deleteMany({ where });
    await db.weeklyReports.deleteMany({ where });
    await db.aiRequests.deleteMany({ where });
    await db.aiUsageMonthly.deleteMany({ where });
    await db.aiFeatureConfigs.deleteMany({ where });
    await db.aiProviders.deleteMany({ where });
    await db.attachmentReferences.deleteMany({ where });
    await db.attachments.deleteMany({ where });
    await db.timeEntryDailyTotals.deleteMany({ where });
    await db.requirementStatusHistory.deleteMany({ where });
    await db.requirements.deleteMany({ where });
    await db.iterationCloseSnapshots.deleteMany({ where });
    await db.iterations.deleteMany({ where });
    await db.projectMemberPeriods.deleteMany({ where });
    await db.projectMembers.deleteMany({ where });
    await db.projects.deleteMany({ where });
    await db.invitations.deleteMany({ where });
    await db.tenantSettings.deleteMany({ where });
    await db.tenantMembers.deleteMany({ where });
    await db.tenants.delete({ where: { id: tenantId } });
    await db.refreshTokens.deleteMany({ where: { userId: { in: userIds } } });
    await db.users.deleteMany({ where: { id: { in: userIds } } });
    const cleanup = {
      completed: true,
      at: new Date().toISOString(),
      command: 'scripts/performance-fixture.mjs cleanup',
    };
    baseline.cleanup = cleanup;
    await writeFile(evidencePath, JSON.stringify(baseline, null, 2) + '\n');
    await writeStatus({ phase: 'cleaned', cleanup });
    console.log(JSON.stringify(cleanup));
  } else {
    console.log(
      JSON.stringify({
        tenantId,
        projects: await db.projects.count({ where: { tenantId } }),
        tasks: await db.tasks.count({ where: { tenantId } }),
        entries: await db.timeEntries.count({ where: { tenantId } }),
      }),
    );
  }
} finally {
  await db.$disconnect();
}
