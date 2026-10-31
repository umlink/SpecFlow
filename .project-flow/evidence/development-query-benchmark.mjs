import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
// Run from repository root: node --env-file=server/.env .project-flow/evidence/development-query-benchmark.mjs
// Restricted to the synthetic development fixture. Only a temporary auth session is written.
if (
  !process.env.DATABASE_URL ||
  process.env.NODE_ENV === 'production' ||
  new URL(process.env.DATABASE_URL).pathname !== '/krflow-dev'
)
  throw Error('Only krflow-dev is allowed.');
const require = createRequire(new URL('../../server/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const { JwtService } = require('@nestjs/jwt');
const { v7 } = require('uuid');
const db = new PrismaClient();
let sid;
const percentile = (values, p) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
try {
  const project = await db.projects.findFirstOrThrow({
    where: { key: 'LOAD110K' },
  });
  if ((await db.tasks.count({ where: { projectId: project.id } })) < 100000)
    throw Error('Expected the synthetic 100k+ task fixture.');
  const user = await db.users.findUniqueOrThrow({
    where: { id: project.leaderId },
  });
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
    {
      sub: user.id,
      sid,
      tokenVersion: user.tokenVersion,
      tenantId: project.tenantId,
    },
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
  async function request(path) {
    const start = performance.now();
    const r = await fetch('http://127.0.0.1:3000' + path, {
      headers: { authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(15000),
    });
    const body = await r.json();
    return {
      ms: Math.round((performance.now() - start) * 10) / 10,
      status: r.status,
      body,
    };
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
  const results = [];
  for (const [name, path] of routes.filter(([name]) =>
    ['priority', 'dashboard', 'risks'].includes(name),
  )) {
    const samples = [];
    for (let i = 0; i < 31; i++) {
      const r = await request(path);
      if (i) samples.push({ ms: r.ms, status: r.status });
    }
    const times = samples.map((s) => s.ms);
    const row = {
      name,
      samples: 30,
      measurements: samples,
      statuses: samples.reduce((a, s) => ((a[s.status] = (a[s.status] ?? 0) + 1), a), {}),
      p50: percentile(times, 0.5),
      p95: percentile(times, 0.95),
      max: Math.max(...times),
    };
    results.push(row);
    console.log(JSON.stringify(row));
  }
  const report = { at: new Date().toISOString(), results };
  await writeFile('/tmp/krflow-speed-final-focused.json', JSON.stringify(report, null, 2));
} finally {
  try {
    if (sid) await db.refreshTokens.deleteMany({ where: { id: sid } });
  } finally {
    await db.$disconnect();
  }
}
