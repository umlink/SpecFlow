import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { v7 } from 'uuid';
if (process.env.KRFLOW_PERF_CLOSE !== '1')
  throw new Error('Set KRFLOW_PERF_CLOSE=1 to close only the retained synthetic fixture.');
const value = process.env.TEST_DATABASE_URL;
if (
  !value ||
  new URL(value).protocol !== 'mysql:' ||
  !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(value).pathname)
)
  throw new Error('Dedicated test DB required');
process.env.DATABASE_URL = value;
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString('base64url');
process.env.CSRF_SECRET ??= randomBytes(48).toString('base64url');
const evidence = new URL('../../.project-flow/evidence/', import.meta.url);
const { tenantId } = JSON.parse(
  await readFile(new URL('performance-baseline.json', evidence), 'utf8'),
);
const diagnosticUrl = new URL(value);
diagnosticUrl.searchParams.set('connection_limit', '1');
const db = new PrismaClient({
  datasourceUrl: diagnosticUrl.toString(),
  log: [{ level: 'query', emit: 'event' }],
  transactionOptions: { maxWait: 200, timeout: 5000, isolationLevel: 'RepeatableRead' },
});
let events = [];
db.$on('query', (e) =>
  events.push({
    operation: e.query.trim().split(/\s+/u)[0]?.toUpperCase(),
    kind: e.query.includes('iteration_close_snapshots')
      ? 'snapshot'
      : e.query.includes('JSON_ARRAYAGG')
        ? 'task-summary-json'
        : e.query.includes('estimate_hours AS estimate')
          ? 'task-metadata'
          : e.query.includes('h.task_id AS id')
            ? 'task-hours'
            : e.query.includes('WITH bounds')
              ? 'burn-main'
              : e.query.includes('COUNT(*) AS count FROM') && e.query.includes('absent')
                ? 'burn-missing'
                : e.query.includes('iteration_scope_events')
                  ? 'scope-events'
                  : e.query.includes('requirements')
                    ? 'requirements'
                    : e.query.includes('iterations')
                      ? 'iterations'
                      : e.query.includes('tasks')
                        ? 'tasks'
                        : e.query.includes('ROLLBACK')
                          ? 'rollback'
                          : e.query.includes('COMMIT')
                            ? 'commit'
                            : e.query.includes('BEGIN')
                              ? 'begin'
                              : 'other',
    durationMs: e.duration,
  }),
);
let app;
const sessionId = v7();
try {
  const tenant = await db.tenants.findUniqueOrThrow({ where: { id: tenantId } });
  if (tenant.name !== 'PERFORMANCE ' + tenantId || !tenant.ownerUserId)
    throw new Error('Synthetic fixture marker missing');
  const user = await db.users.findUniqueOrThrow({ where: { id: tenant.ownerUserId } });
  const iteration = await db.iterations.findFirstOrThrow({
    where: { tenantId, name: 'Dense baseline iteration' },
  });
  const { AppModule } = await import('../dist/app.module.js');
  const { PrismaService } = await import('../dist/infrastructure/database/prisma.service.js');
  const { AuthService } = await import('../dist/modules/identity/auth.service.js');
  const { IterationExecutionService } =
    await import('../dist/modules/iterations/iteration-execution.service.js');
  const { setupApp } = await import('../dist/bootstrap/setup-app.js');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue(db)
    .compile();
  app = module.createNestApplication(new FastifyAdapter(), { logger: false });
  await setupApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await db.refreshTokens.create({
    data: {
      id: v7(),
      userId: user.id,
      familyId: sessionId,
      tokenHash: randomBytes(32).toString('hex'),
      userTokenVersion: user.tokenVersion,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const access = await app.get(AuthService).issueAccess(
    {
      userId: user.id,
      sessionId,
      tokenVersion: user.tokenVersion,
      tenantId,
      platformRole: 'none',
    },
    tenantId,
  );
  if (iteration.status !== 'active') throw new Error('Dense iteration is not active');
  const timeoutMatch = /timeout:\s*(\d+)/u.exec(
    app.get(IterationExecutionService).close.toString(),
  );
  const closeTransactionBudgetMs = Number(timeoutMatch?.[1]);
  if (!Number.isSafeInteger(closeTransactionBudgetMs) || closeTransactionBudgetMs <= 0)
    throw new Error('Unable to read explicit close transaction budget');
  const state = async () => {
    const [current, tasks, snapshots, snapshotItems, scopes, audits, keys] = [
      await db.iterations.findUniqueOrThrow({
        where: { id: iteration.id },
        select: { id: true, status: true, version: true, actualEndedAt: true },
      }),
      await db.$queryRaw`SELECT COUNT(*) AS total,SUM(version) AS versions,SUM(has_close_snapshot) AS frozen,SUM(iteration_id=${iteration.id}) AS assigned,SUM(status IN ('todo','in_progress','blocked')) AS running FROM tasks WHERE tenant_id=${tenantId} AND project_id=${iteration.projectId}`,
      await db.iterationCloseSnapshots.count({ where: { tenantId, iterationId: iteration.id } }),
      await db.$queryRaw`SELECT COALESCE(SUM(JSON_LENGTH(snapshot_json,'$.tasks')),0) AS tasks FROM iteration_close_snapshots WHERE tenant_id=${tenantId} AND iteration_id=${iteration.id}`,
      await db.iterationScopeEvents.count({ where: { tenantId, iterationId: iteration.id } }),
      await db.auditLogs.count({
        where: { tenantId, action: 'iteration.close', objectId: iteration.id },
      }),
      await db.idempotencyKeys.count({ where: { tenantId, scope: 'iteration.close' } }),
    ];
    return JSON.parse(
      JSON.stringify(
        { current, tasks, snapshots, snapshotItems, scopes, audits, keys },
        (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
      ),
    );
  };
  const readState = async () => {
    try {
      return await state();
    } catch (error) {
      if (error.code !== 'P1017') throw error;
      await db.$disconnect();
      await db.$connect();
      return state();
    }
  };
  const before = await readState();
  const path = `/api/tenants/${tenantId}/projects/${iteration.projectId}/iterations/${iteration.id}`;
  const headers = { authorization: 'Bearer ' + access.accessToken };
  const previewStart = performance.now();
  const preview = await app.inject({ method: 'GET', url: path + '/close-preview', headers });
  if (preview.statusCode !== 200) throw new Error('Close preview failed: ' + preview.statusCode);
  const body = preview.json().data;
  const previewMs = performance.now() - previewStart;
  events = [];
  const begin = performance.now();
  const response = await app.inject({
    method: 'POST',
    url: path + '/close',
    headers: { ...headers, 'idempotency-key': v7() },
    payload: { version: body.version, summaryHash: body.summaryHash, confirmCarryOver: true },
  });
  const wallMs = performance.now() - begin;
  const queryEvents = [...events];
  const after = await readState();
  const success = response.statusCode === 200;
  const rollbackVerified = !success && JSON.stringify(before) === JSON.stringify(after);
  const atomicVerified =
    success &&
    after.current.status === 'completed' &&
    after.current.actualEndedAt !== null &&
    after.current.version === before.current.version + 1 &&
    after.snapshots === before.snapshots + 1 &&
    Number(after.snapshotItems[0].tasks) === Number(before.snapshotItems[0].tasks) + 40000 &&
    Number(after.tasks[0].total) === 40000 &&
    Number(after.tasks[0].frozen) === 40000 &&
    Number(after.tasks[0].versions) === Number(before.tasks[0].versions) + 40000 &&
    Number(after.tasks[0].assigned) ===
      Number(before.tasks[0].assigned) - Number(before.tasks[0].running) &&
    after.scopes === before.scopes + Number(before.tasks[0].running) &&
    after.audits === before.audits + 1 &&
    after.keys === before.keys + 1;
  const followUps = [];
  if (success) {
    for (const suffix of ['/closes', '/closes/1', '/burndown']) {
      const started = performance.now();
      const detail = await app.inject({ method: 'GET', url: path + suffix, headers });
      const envelope = detail.json();
      const json = detail.statusCode === 200 ? envelope.data : envelope;
      followUps.push({
        path: suffix,
        wallMs: performance.now() - started,
        status: detail.statusCode,
        responseBytes: detail.rawPayload.length,
        errorCode: detail.statusCode === 200 ? null : json.code,
        total: json.total ?? null,
        listItems: json.items?.length ?? null,
        closeSeq: json.closeSeq ?? null,
        snapshotTasks: json.snapshot?.tasks?.length ?? null,
        snapshotTaskCount: json.snapshot?.summary?.taskCount ?? null,
        snapshotRemainingCount: json.snapshot?.summary?.remainingCount ?? null,
        pointCount: json.points?.length ?? null,
        lastRemaining: json.points?.at(-1)?.remaining ?? null,
        historyInsufficient: json.historyInsufficient ?? null,
      });
    }
  }
  const followUpsVerified =
    success &&
    followUps.length === 3 &&
    followUps.every((row) => row.status === 200) &&
    followUps[0]?.total === 1 &&
    followUps[0]?.listItems === 1 &&
    followUps[1]?.closeSeq === 1 &&
    followUps[1]?.snapshotTasks === 40000 &&
    followUps[1]?.snapshotTaskCount === 40000 &&
    followUps[1]?.snapshotRemainingCount === Number(before.tasks[0].running) &&
    followUps[2]?.pointCount > 0 &&
    followUps[2]?.lastRemaining === Number(before.tasks[0].running) &&
    followUps[2]?.historyInsufficient === false;
  const results = [
    {
      wallMs,
      previewMs,
      status: response.statusCode,
      errorCode: success ? null : response.json().code,
      success,
      atomicVerified,
      rollbackVerified,
      followUps,
      followUpsVerified,
      before,
      after,
      queryDurationMs: queryEvents.reduce((sum, e) => sum + e.durationMs, 0),
      queryEvents,
    },
  ];
  const compiledSha256 = {};
  for (const file of [
    'iteration-queries.js',
    'iteration-execution.service.js',
    'iterations.service.js',
  ]) {
    compiledSha256[file] = createHash('sha256')
      .update(await readFile(new URL('../dist/modules/iterations/' + file, import.meta.url)))
      .digest('hex');
  }
  await writeFile(
    new URL('performance-iteration-close.json', evidence),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        scope: `Real Fastify 40k-task atomic close; explicit ${closeTransactionBudgetMs}ms close-only bulk transaction budget read from compiled service; no raw SQL/parameters recorded; retained synthetic tenant only`,
        compiledSha256,
        closeTransactionBudgetMs,
        results,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify(results));
  if (!success || !atomicVerified || !followUpsVerified) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({ stage: 'close-gate', errorCode: error.code ?? error.name }));
  process.exitCode = 1;
} finally {
  await db.refreshTokens.deleteMany({ where: { familyId: sessionId } });
  if (app) await app.close();
  await db.$disconnect();
}
