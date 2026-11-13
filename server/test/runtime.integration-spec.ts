import { cleanupRequirementSources } from './support/requirement-cleanup.js';
import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaClient } from '@prisma/client';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { testDatabase } from './support/database.js';
const db = testDatabase(),
  execute = promisify(execFile),
  serverDir = fileURLToPath(new URL('..', import.meta.url));
const ids = {
  owner: '01900000-0000-7000-8000-000000000001',
  tenant: '01900000-0000-7000-8000-000000000002',
  project: '01900000-0000-7000-8000-000000000003',
  task: '01900000-0000-7000-8000-000000000008',
};
let app: NestFastifyApplication,
  createdDemo = false;
const down = new PrismaClient({
  datasourceUrl: 'mysql://fixture:fixture@127.0.0.1:1/krflow_test?connect_timeout=1&pool_timeout=1',
});
async function make(unreachable = false) {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  if (unreachable) builder.overrideProvider(PrismaService).useValue(down);
  const module = await builder.compile(),
    instance = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
  await setupApp(instance);

  installEnvelopePayloadReader(instance);
  await instance.init();
  await instance.getHttpAdapter().getInstance().ready();
  return instance;
}
beforeAll(async () => {
  app = await make();
});
afterAll(async () => {
  await app?.close();
  await down.$disconnect();
  if (createdDemo)
    await db.$transaction(async (tx) => {
      await tx.tasks.deleteMany({ where: { tenantId: ids.tenant } });
      await cleanupRequirementSources(tx, { tenantId: ids.tenant });
      await tx.requirements.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.projectMemberPeriods.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.projectMembers.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.projects.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.tenantSettings.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.tenantMembers.deleteMany({ where: { tenantId: ids.tenant } });
      await tx.tenants.deleteMany({ where: { id: ids.tenant } });
      await tx.users.deleteMany({ where: { id: ids.owner } });
    });
  await db.$disconnect();
});
describe('runtime delivery real HTTP/MySQL', () => {
  it('keeps liveness independent and reports migrated MySQL ready without optional external services', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/health/live' })).statusCode).toBe(200);
    const response = await app.inject({ method: 'GET', url: '/api/health/ready' });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<unknown>()).toEqual({ status: 'ok', database: 'ok' });
    expect(
      (await app.inject({ method: 'GET', url: '/api/health/ready?verbose=true' })).statusCode,
    ).toBe(400);
  });
  it('returns safe 503 on real unreachable database while keeping live healthy', async () => {
    const offline = await make(true);
    try {
      const response = await offline.inject({ method: 'GET', url: '/api/health/ready' });
      expect(response.statusCode, response.body).toBe(503);
      expect(z.object({ code: z.number() }).parse(response.json<unknown>()).code).toBe(
        errorCodeNumbers.DEPENDENCY_UNAVAILABLE,
      );
      expect(response.body).not.toContain('fixture');
      expect(response.body).not.toContain('127.0.0.1');
      expect((await offline.inject({ method: 'GET', url: '/api/health/live' })).statusCode).toBe(
        200,
      );
    } finally {
      await offline.close();
    }
  });
  it('runs the actual demo CLI twice without changing existing passwords or content', async () => {
    if (
      (await db.users.findUnique({ where: { id: ids.owner } })) ||
      (await db.tenants.findUnique({ where: { id: ids.tenant } }))
    )
      throw new Error('Reserved demo fixtures already exist; refusing to modify them.');
    createdDemo = true;
    const env = {
      ...process.env,
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      DEMO_OWNER_PASSWORD: 'Demo-fixture-only-47!',
    };
    const first = await execute(process.execPath, ['scripts/seed-demo.mjs'], {
      cwd: serverDir,
      env,
    });
    expect(
      z
        .object({ ok: z.literal(true), ownerCreated: z.literal(true) })
        .parse(JSON.parse(first.stdout) as unknown).ok,
    ).toBe(true);
    const account = await db.users.findUniqueOrThrow({ where: { id: ids.owner } });
    await db.tasks.update({ where: { id: ids.task }, data: { title: 'User-edited demo task' } });
    const second = await execute(process.execPath, ['scripts/seed-demo.mjs'], {
      cwd: serverDir,
      env: { ...env, DEMO_OWNER_PASSWORD: 'Different-fixture-only-58!' },
    });
    expect(
      z
        .object({ ok: z.literal(true), ownerCreated: z.literal(false) })
        .parse(JSON.parse(second.stdout) as unknown).ok,
    ).toBe(true);
    expect((await db.users.findUniqueOrThrow({ where: { id: ids.owner } })).passwordHash).toBe(
      account.passwordHash,
    );
    expect((await db.tasks.findUniqueOrThrow({ where: { id: ids.task } })).title).toBe(
      'User-edited demo task',
    );
    expect(await db.projectMembers.count({ where: { projectId: ids.project } })).toBe(1);
    expect(await db.projectMemberPeriods.count({ where: { projectId: ids.project } })).toBe(1);
  });
  it('starts the real main process and exits cleanly after SIGTERM', async () => {
    // Resolve the repository-pinned package manager version instead of a host shim
    // that may enforce unrelated global install policy before running the script.
    await execute('corepack', ['pnpm', 'build'], { cwd: serverDir, env: process.env });
    const { createServer } = await import('node:net');
    const reservation = createServer();
    await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
    const address = reservation.address();
    if (!address || typeof address === 'string') throw new Error('Port allocation failed');
    const port = address.port;
    await new Promise<void>((resolve, reject) =>
      reservation.close((error) => (error ? reject(error) : resolve())),
    );
    const child = spawn(process.execPath, ['dist/main.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        HOST: '127.0.0.1',
        PORT: String(port),
      },
      stdio: 'ignore',
    });
    const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
      child.once('exit', (code, signal) => resolve({ code, signal })),
    );
    try {
      let ready = false;
      for (let i = 0; i < 50; i++) {
        try {
          const response = await fetch('http://127.0.0.1:' + port + '/api/health/ready', {
            signal: AbortSignal.timeout(500),
          });
          if (response.ok) {
            ready = true;
            break;
          }
        } catch {
          /* Retry only bounded local startup polling. */
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(ready).toBe(true);
      child.kill('SIGTERM');
      const result = await Promise.race([
        exit,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error('SIGTERM deadline exceeded')), 10000);
          timer.unref();
        }),
      ]);
      expect(result).toEqual({ code: 0, signal: null });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await exit;
    }
  });
});
