import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { randomBytes, createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { v7 } from 'uuid';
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
const db = new PrismaClient({
  datasourceUrl: value,
  log: [{ level: 'query', emit: 'event' }],
  transactionOptions: { maxWait: 200, timeout: 5000, isolationLevel: 'RepeatableRead' },
});
let events = [];
db.$on('query', (e) =>
  events.push({
    kind: e.query.includes('JSON_ARRAYAGG')
      ? 'task-summary-json'
      : e.query.includes('estimate_hours AS estimate')
        ? 'task-metadata'
        : e.query.includes('h.task_id AS id')
          ? 'task-hours'
          : e.query.includes('requirements')
            ? 'requirements'
            : e.query.includes('iterations')
              ? 'iterations'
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
  const results = [];
  for (let i = 0; i < 3; i++) {
    events = [];
    const begin = performance.now();
    const response = await app.inject({
      method: 'GET',
      url: `/api/tenants/${tenantId}/projects/${iteration.projectId}/iterations/${iteration.id}/close-preview`,
      headers: { authorization: 'Bearer ' + access.accessToken },
    });
    results.push({
      wallMs: performance.now() - begin,
      status: response.statusCode,
      errorCode: response.statusCode === 200 ? null : response.json().code,
      queryDurationMs: events.reduce((sum, e) => sum + e.durationMs, 0),
      queryEvents: [...events],
    });
  }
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
    new URL('performance-preview-profile.json', evidence),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        scope:
          'Real Fastify/guards with 5s ordinary Prisma defaults and module-specific 10s snapshot preview transaction; query events contain no raw SQL or parameters; shared test DB',
        compiledSha256,
        results,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify(results));
} finally {
  await db.refreshTokens.deleteMany({ where: { familyId: sessionId } });
  if (app) await app.close();
  await db.$disconnect();
}
