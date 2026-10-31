import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
// Requires baseline f799524 on local port 3000 and candidate on local port 3001.
if (
  !process.env.DATABASE_URL ||
  process.env.NODE_ENV === 'production' ||
  new URL(process.env.DATABASE_URL).pathname !== '/krflow-dev'
)
  throw Error('Only the synthetic krflow-dev fixture is allowed.');
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { JwtService } = require('@nestjs/jwt');
const { v7 } = require('uuid');
const db = new PrismaClient();
let sid;
const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
try {
  const project = await db.projects.findFirstOrThrow({ where: { key: 'LOAD110K' } });
  if ((await db.tasks.count({ where: { projectId: project.id } })) < 100000)
    throw Error('Expected 100k+ synthetic tasks');
  const user = await db.users.findUniqueOrThrow({ where: { id: project.leaderId } });
  sid = v7();
  await db.refreshTokens.create({
    data: {
      id: sid,
      userId: user.id,
      familyId: sid,
      tokenHash: randomBytes(32).toString('hex'),
      userTokenVersion: user.tokenVersion,
      expiresAt: new Date(Date.now() + 600000),
    },
  });
  const token = await new JwtService().signAsync(
    { sub: user.id, sid, tokenVersion: user.tokenVersion, tenantId: project.tenantId },
    {
      secret: process.env.JWT_ACCESS_SECRET,
      algorithm: 'HS256',
      expiresIn: 600,
      issuer: 'aiflow',
      audience: 'aiflow-web',
    },
  );
  const base = `/api/tenants/${project.tenantId}/projects/${project.id}`;
  const task = await db.tasks.findFirstOrThrow({
    where: { projectId: project.id, assigneeId: { not: null } },
    select: { id: true, assigneeId: true, iterationId: true },
  });
  async function request(path, port = 3000) {
    const start = performance.now();
    const r = await fetch('http://127.0.0.1:' + port + path, {
      headers: { authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(15000),
    });
    const body = await r.json();
    return { ms: Math.round((performance.now() - start) * 10) / 10, status: r.status, body };
  }
  const first = await request(base + '/tasks?limit=30');
  if (first.status !== 200)
    throw Error('Authentication/probe failed: ' + first.status + ' ' + JSON.stringify(first.body));
  const cursor = first.body.data.pageInfo.nextCursor;
  const routes = [
    ['task list', base + '/tasks?limit=30'],
    ...['todo', 'in_progress', 'blocked', 'done'].map((s) => [
      'board ' + s,
      base + '/tasks?limit=30&status=' + s,
    ]),
    ['next page', base + '/tasks?limit=30&cursor=' + encodeURIComponent(cursor)],
    ['priority', base + '/tasks?limit=30&priority=P1'],
    ['assignee', base + '/tasks?limit=30&assigneeId=' + task.assigneeId],
    ['iteration', base + '/tasks?limit=30&iterationId=' + task.iterationId],
    ['detail', base + '/tasks/' + task.id],
    ['requirements', base + '/requirements?limit=30'],
    ['iterations', base + '/iterations?limit=20'],
    ['dashboard', base + '/dashboard'],
    ['risks', base + '/risks?limit=30'],
  ];

  const extraRoutes = [
    ['priority + status', base + '/tasks?limit=30&priority=P1&status=todo'],
    ['priority + assignee', base + '/tasks?limit=30&priority=P1&assigneeId=' + task.assigneeId],
    ['priority + iteration', base + '/tasks?limit=30&priority=P1&iterationId=' + task.iterationId],
    ['unassigned', base + '/tasks?limit=30&unassigned=true'],
    ['unplanned', base + '/tasks?limit=30&unplanned=true'],
    ['risk blocked', base + '/risks?limit=30&type=blocked'],
    ['risk overdue', base + '/risks?limit=30&type=overdue'],
    ['risk overload', base + '/risks?limit=30&type=overload'],
    ['risk requirements', base + '/risks?limit=30&type=requirement_without_tasks'],
    ['risk overtime', base + '/risks?limit=30&type=overtime'],
    ['risk project due', base + '/risks?limit=30&type=project_due'],
    ['load page', base + '/dashboard?loadOffset=20&loadLimit=20'],
  ];
  const normalize = (value) =>
    Array.isArray(value)
      ? value.map(normalize)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .filter(([key]) => !['dataAsOf', 'requestId'].includes(key))
              .map(([key, v]) => [key, normalize(v)]),
          )
        : value;
  const comparisons = [];
  for (const [name, path] of [...routes, ...extraRoutes]) {
    const old = await request(path, 3000),
      current = await request(path, 3001);
    if (old.status !== 200 || current.status !== 200)
      throw Error(name + ' failed: ' + old.status + '/' + current.status);
    assert.deepStrictEqual(normalize(current.body), normalize(old.body), name);
    comparisons.push({ name, equal: true, baselineMs: old.ms, optimizedMs: current.ms });
  }
  const measured = [];
  for (const [name, path] of routes.filter(([name]) =>
    ['priority', 'dashboard', 'risks'].includes(name),
  )) {
    await request(path, 3000);
    await request(path, 3001);
    const samples = [];
    for (let i = 0; i < 30; i++) {
      const pair = {};
      for (const port of i % 2 ? [3001, 3000] : [3000, 3001])
        pair[port] = await request(path, port);
      assert.equal(pair[3000].status, 200, name + ' baseline');
      assert.equal(pair[3001].status, 200, name + ' optimized');
      assert.deepStrictEqual(normalize(pair[3001].body), normalize(pair[3000].body), name);
      samples.push({
        baselineMs: pair[3000].ms,
        optimizedMs: pair[3001].ms,
        baselineStatus: pair[3000].status,
        optimizedStatus: pair[3001].status,
      });
    }
    const summarize = (time, status) => ({
      samples: samples.length,
      statuses: samples.reduce((a, s) => ((a[s[status]] = (a[s[status]] ?? 0) + 1), a), {}),
      p50: percentile(
        samples.map((s) => s[time]),
        0.5,
      ),
      p95: percentile(
        samples.map((s) => s[time]),
        0.95,
      ),
      max: Math.max(...samples.map((s) => s[time])),
    });
    const row = {
      name,
      baseline: summarize('baselineMs', 'baselineStatus'),
      optimized: summarize('optimizedMs', 'optimizedStatus'),
      measurements: samples,
    };
    measured.push(row);
    console.log(JSON.stringify({ name, baseline: row.baseline, optimized: row.optimized }));
  }
  const concurrent = [];
  for (const [name, path, concurrency] of [
    ['dashboard', base + '/dashboard', 3],
    ['risks', base + '/risks?limit=30', 3],
    ['tasks', base + '/tasks?limit=30&status=todo', 5],
  ]) {
    const samples = [];
    for (let i = 0; i < 3; i++) {
      const rows = await Promise.all(
        Array.from({ length: concurrency }, () => request(path, 3001)),
      );
      samples.push(...rows.map(({ ms, status }) => ({ ms, status })));
    }
    concurrent.push({
      name,
      concurrency,
      samples,
      statuses: samples.reduce((a, s) => ((a[s.status] = (a[s.status] ?? 0) + 1), a), {}),
      p50: percentile(
        samples.map((s) => s.ms),
        0.5,
      ),
      p95: percentile(
        samples.map((s) => s.ms),
        0.95,
      ),
      max: Math.max(...samples.map((s) => s.ms)),
    });
  }
  await writeFile(
    '/tmp/krflow-round2-comparison.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        baselineCommit: 'f799524',
        database: 'krflow-dev',
        tasks: await db.tasks.count({ where: { projectId: project.id } }),
        method:
          'One warmup per endpoint/server, 30 paired sequential samples, alternating server order; real HTTP parsed JSON; same live database and token. Bodies compared excluding dataAsOf/requestId only.',
        comparisons,
        measured,
        concurrent,
      },
      null,
      2,
    ),
  );
} finally {
  try {
    if (sid) await db.refreshTokens.deleteMany({ where: { id: sid } });
  } finally {
    await db.$disconnect();
  }
}
