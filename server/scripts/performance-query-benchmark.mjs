import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { v7 } from 'uuid';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';

const group = process.argv[2] ?? 'all';
if (!['all', 'search', 'aggregates', 'aggregate-dimensions', 'iterations'].includes(group))
  throw new Error('Unknown benchmark group.');
const samples = z.coerce
  .number()
  .int()
  .min(1)
  .max(100)
  .parse(process.env.KRFLOW_PERF_SAMPLES ?? 20);
const value = process.env.TEST_DATABASE_URL;
if (!value || !/^\/krflow_test(?:_[a-z0-9]+)?$/.test(new URL(value).pathname))
  throw new Error('Dedicated test DB required.');
process.env.DATABASE_URL = value;
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString('base64url');
process.env.CSRF_SECRET ??= randomBytes(48).toString('base64url');
const evidencePath = new URL(
  '../../.project-flow/evidence/performance-baseline.json',
  import.meta.url,
);
const { tenantId } = z
  .object({ tenantId: z.uuidv7() })
  .parse(JSON.parse(await readFile(evidencePath, 'utf8')));
const db = new PrismaClient({ datasourceUrl: value });
let app;
try {
  const tenant = await db.tenants.findUniqueOrThrow({ where: { id: tenantId } });
  if (tenant.name !== 'PERFORMANCE ' + tenantId || !tenant.ownerUserId)
    throw new Error('Synthetic fixture marker missing.');
  const [project, user] = await Promise.all([
    db.projects.findFirstOrThrow({
      where: { tenantId, name: 'Scoped project' },
      select: { id: true },
    }),
    db.users.findUniqueOrThrow({
      where: { id: tenant.ownerUserId },
      select: { id: true, tokenVersion: true },
    }),
  ]);
  const counts = {
    tasks: await db.tasks.count({ where: { tenantId } }),
    entries: await db.timeEntries.count({ where: { tenantId } }),
  };
  if (counts.tasks !== 200000 || counts.entries !== 1000000)
    throw new Error('Wait for the complete 200k/1m fixture before measuring.');
  const { AppModule } = await import('../dist/app.module.js');
  const { setupApp } = await import('../dist/bootstrap/setup-app.js');
  const { AuthService } = await import('../dist/modules/identity/auth.service.js');
  app = await NestFactory.create(AppModule, new FastifyAdapter(), { logger: false });
  await setupApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const sessionId = v7();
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
  const iteration = await db.iterations.findFirstOrThrow({
    where: { tenantId, projectId: project.id, name: 'Dense baseline iteration' },
    select: { id: true },
  });
  const base = `/api/tenants/${tenantId}/projects/${project.id}`;
  const routes = [];
  if (group === 'all' || group === 'search')
    routes.push(
      ['task-list', base + '/tasks?limit=20', 800],
      ['task-status-list', base + '/tasks?status=todo&limit=20', 800],
      [
        'search-fulltext',
        `/api/tenants/${tenantId}/search?q=${encodeURIComponent('性能')}&limit=20`,
        1000,
      ],
      [
        'search-one-character',
        `/api/tenants/${tenantId}/search?q=${encodeURIComponent('检')}&limit=20`,
        1000,
      ],
    );
  if (group === 'all' || group === 'aggregates')
    routes.push(
      ['dashboard', base + '/dashboard', 1500],
      ['time-summary', base + '/time-summary?startDate=2025-10-01&endDate=2026-10-28', 1500],
    );
  if (group === 'aggregate-dimensions')
    routes.push(
      [
        'time-summary-owner-filter',
        base + '/time-summary?startDate=2025-10-01&endDate=2026-10-28&userId=' + user.id,
        1500,
      ],
      [
        'time-summary-user-groups',
        base + '/time-summary?startDate=2025-10-01&endDate=2026-10-28&groupBy=user',
        1500,
      ],
    );
  if (group === 'all' || group === 'iterations')
    routes.push(
      ['iteration-detail', base + '/iterations/' + iteration.id, null],
      ['iteration-close-preview', base + '/iterations/' + iteration.id + '/close-preview', null],
      ['iteration-burndown', base + '/iterations/' + iteration.id + '/burndown', null],
    );
  const compiled = {};
  for (const file of [
    'modules/insights/workbench-search.service.js',
    'modules/insights/literal-search-query.js',
    'modules/insights/insights.service.js',
    'modules/timesheets/timesheets.service.js',
    'modules/timesheets/timesheet-queries.js',
    'modules/timesheets/project-time-facts.js',
    'modules/iterations/iteration-queries.js',
    'modules/iterations/iteration-execution.service.js',
    'modules/iterations/iterations.service.js',
  ])
    compiled[file] = createHash('sha256')
      .update(await readFile(new URL('../dist/' + file, import.meta.url)))
      .digest('hex');
  const results = [];
  for (const [name, path, targetMs] of routes) {
    const values = [];
    for (let i = 0; i < samples + 1; i++) {
      const begin = performance.now();
      const response = await app.inject({
        method: 'GET',
        url: path,
        headers: { authorization: 'Bearer ' + access.accessToken },
      });
      let errorCode = null;
      if (response.statusCode !== 200) {
        try {
          errorCode = response.json().code;
        } catch {
          errorCode = 'NON_JSON_ERROR';
        }
      }
      values.push({
        ms: performance.now() - begin,
        status: response.statusCode,
        bytes: response.rawPayload.length,
        errorCode,
      });
    }
    const warm = values.slice(1),
      sorted = warm.map((row) => row.ms).sort((a, b) => a - b),
      p95Ms = sorted[Math.ceil(sorted.length * 0.95) - 1];
    const result = {
      name,
      targetMs,
      firstObserved: values[0],
      samples: warm,
      p95Ms,
      allSuccess: values.every((row) => row.status === 200),
      meetsObservedTarget:
        targetMs === null ? null : warm.every((row) => row.status === 200) && p95Ms < targetMs,
    };
    results.push(result);
    console.log(JSON.stringify({ name, p95Ms, statuses: warm.map((row) => row.status), targetMs }));
  }
  const output = {
    scope:
      'Single-tenant real Fastify/MySQL recheck; serial admitted requests; first-observed separated, not a controlled cold-cache or multi-replica SLA.',
    group,
    at: new Date().toISOString(),
    tenantId,
    projectId: project.id,
    counts,
    compiledSha256: compiled,
    memory: process.memoryUsage(),
    resourceUsage: process.resourceUsage(),
    results,
  };
  await writeFile(
    new URL('../../.project-flow/evidence/performance-recheck-' + group + '.json', import.meta.url),
    JSON.stringify(output, null, 2) + '\n',
  );
} finally {
  if (app) await app.close();
  await db.$disconnect();
}
