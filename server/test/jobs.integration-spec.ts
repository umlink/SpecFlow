import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { z } from 'zod';
import { ConfigService } from '@nestjs/config';
import { JobsScheduler } from '../src/modules/jobs/jobs.scheduler.js';
import { newId } from '../src/common/utils/id.js';
import { PrismaService } from '../src/infrastructure/database/prisma.service.js';
import { JobsModule } from '../src/modules/jobs/jobs.module.js';
import { JobsService } from '../src/modules/jobs/jobs.service.js';
import { jobHandler } from '../src/modules/jobs/job-handler.js';
import { testDatabase } from './support/database.js';

const db = testDatabase();
const ids: string[] = [];
async function fixture(maxAttempts = 3) {
  const id = newId();
  ids.push(id);
  return db.jobs.create({
    data: {
      id,
      type: 'audit_retention_cleanup',
      payloadJson: { test: true },
      status: 'pending',
      runAt: new Date(0),
      maxAttempts,
    },
  });
}
function gate() {
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe('MySQL jobs claim and execution fencing', () => {
  let module: TestingModule;
  let service: JobsService;
  beforeAll(async () => {
    module = await Test.createTestingModule({ imports: [JobsModule] })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    service = module.get(JobsService);
  });
  afterEach(async () => {
    await db.jobs.deleteMany({ where: { id: { in: ids.splice(0) } } });
  });
  afterAll(async () => {
    await module.close();
    await db.$disconnect();
  });

  it('two workers cannot claim the same pending row', async () => {
    const row = await fixture();
    const claims = await Promise.all([
      service.claimOne('worker-a', ['audit_retention_cleanup']),
      service.claimOne('worker-b', ['audit_retention_cleanup']),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.find(Boolean)?.id).toBe(row.id);
    expect((await db.jobs.findUniqueOrThrow({ where: { id: row.id } })).attempts).toBe(1);
  });

  it('SKIP LOCKED claims another row without waiting on the first row', async () => {
    const first = await fixture();
    const second = await fixture();
    const locked = gate();
    const unlock = gate();
    const holding = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM jobs WHERE id=${first.id} FOR UPDATE`;
      locked.release();
      await unlock.wait;
    });
    await locked.wait;
    try {
      expect((await service.claimOne('worker-b', ['audit_retention_cleanup']))?.id).toBe(second.id);
    } finally {
      unlock.release();
      await holding;
    }
  });

  it('expired claims are reclaimed and old tokens cannot succeed or fail', async () => {
    const row = await fixture();
    const old = await service.claimOne('worker-a', ['audit_retention_cleanup']);
    expect(old).not.toBeNull();
    if (!old) throw new Error('Claim was not acquired');
    await db.jobs.update({ where: { id: row.id }, data: { leaseExpiresAt: new Date(0) } });
    expect(await service.complete(old)).toBe(false);
    expect(await service.recoverExpired()).toBeGreaterThanOrEqual(1);
    const next = await service.claimOne('worker-b', ['audit_retention_cleanup']);
    if (!next) throw new Error('Recovered claim was not acquired');
    expect(next.runToken).not.toBe(old.runToken);
    expect(next.attempts).toBe(2);
    expect(await service.complete(old)).toBe(false);
    expect(await service.fail(old)).toBe(false);
    expect(await service.complete(next)).toBe(true);
  });

  it('maximum attempts end in failed for both explicit failure and expiry', async () => {
    const first = await fixture(1);
    const claim = await service.claimOne('worker-a', ['audit_retention_cleanup']);
    if (!claim) throw new Error('Claim was not acquired');
    expect(await service.fail(claim, 'HANDLER_FAILED', 0)).toBe(true);
    expect((await db.jobs.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('failed');
    const second = await fixture(1);
    await service.claimOne('worker-a', ['audit_retention_cleanup']);
    await db.jobs.update({ where: { id: second.id }, data: { leaseExpiresAt: new Date(0) } });
    await service.recoverExpired();
    expect((await db.jobs.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('failed');
  });

  it('lost lease rolls back final business writes in the same transaction', async () => {
    const row = await fixture();
    const claim = await service.claimOne('worker-a', ['audit_retention_cleanup']);
    if (!claim) throw new Error('Claim was not acquired');
    const effect = await fixture();
    await db.jobs.update({ where: { id: row.id }, data: { leaseExpiresAt: new Date(0) } });
    expect(
      await service.complete(claim, async (tx) => {
        await tx.jobs.update({ where: { id: effect.id }, data: { lastError: 'MUST_ROLL_BACK' } });
      }),
    ).toBe(false);
    expect((await db.jobs.findUniqueOrThrow({ where: { id: effect.id } })).lastError).toBeNull();
  });

  it('successful final callback and completion commit together once', async () => {
    await fixture();
    const claim = await service.claimOne('worker-a', ['audit_retention_cleanup']);
    if (!claim) throw new Error('Claim was not acquired');
    const effect = await fixture();
    expect(
      await service.complete(claim, async (tx) => {
        await tx.jobs.update({ where: { id: effect.id }, data: { lastError: 'EFFECT_COMMITTED' } });
      }),
    ).toBe(true);
    expect(await service.complete(claim)).toBe(false);
    expect((await db.jobs.findUniqueOrThrow({ where: { id: effect.id } })).lastError).toBe(
      'EFFECT_COMMITTED',
    );
  });

  it('executes outside the claim transaction and does not claim ahead of a busy slot', async () => {
    const first = await fixture();
    const next = await fixture();
    const started = gate();
    const finish = gate();
    const handlers = {
      audit_retention_cleanup: jobHandler({
        payload: z.object({ test: z.literal(true) }),
        execute: async () => {
          started.release();
          await finish.wait;
        },
      }),
    };
    const running = service.runOnce('worker-a', handlers);
    await started.wait;
    try {
      // A still-held claim transaction would block this update of the claimed row.
      await db.jobs.update({ where: { id: first.id }, data: { lastError: 'EXTERNAL_PHASE' } });
      expect(await service.runOnce('worker-a', handlers)).toBe('busy');
      expect((await db.jobs.findUniqueOrThrow({ where: { id: next.id } })).status).toBe('pending');
    } finally {
      finish.release();
    }
    expect(await running).toBe('succeeded');
  });

  it('retains the execution slot after abort until the external operation settles', async () => {
    await fixture();
    const aborted = gate();
    const finish = gate();
    const handlers = {
      audit_retention_cleanup: jobHandler({
        payload: z.object({ test: z.literal(true) }),
        execute: async (_payload, context) => {
          context.signal.addEventListener('abort', aborted.release, { once: true });
          if (context.signal.aborted) aborted.release();
          await finish.wait;
        },
      }),
    };
    const running = service.runOnce('worker-a', handlers, 100);
    await aborted.wait;
    try {
      expect(await service.runOnce('worker-a', handlers)).toBe('busy');
    } finally {
      finish.release();
    }
    expect(await running).toBe('lost');
  });

  it('does not store secrets thrown by an executing handler', async () => {
    const row = await fixture(1);
    const handlers = {
      audit_retention_cleanup: jobHandler({
        payload: z.object({ test: z.literal(true) }),
        execute: () => Promise.reject(new Error('private-secret')),
      }),
    };
    expect(await service.runOnce('worker-a', handlers)).toBe('failed');
    expect((await db.jobs.findUniqueOrThrow({ where: { id: row.id } })).lastError).toBe(
      'HANDLER_FAILED',
    );
  });

  it('validates handler payload without persisting untrusted exception text', async () => {
    const row = await fixture(1);
    const handlers = {
      audit_retention_cleanup: jobHandler({
        payload: z.object({ token: z.string() }),
        execute: () => Promise.reject(new Error('private-secret')),
      }),
    };
    expect(await service.runOnce('worker-a', handlers)).toBe('failed');
    const result = await db.jobs.findUniqueOrThrow({ where: { id: row.id } });
    expect(result.status).toBe('failed');
    expect(result.lastError).toBe('HANDLER_FAILED');
  });
  it('schedule tick is inert in tests and dispatches only registered typed handlers otherwise', async () => {
    const row = await fixture();
    const runtimeJobs = new JobsService(module.get(PrismaService));
    const testScheduler = new JobsScheduler(runtimeJobs, new ConfigService({ NODE_ENV: 'test' }));
    await testScheduler.tick();
    expect((await db.jobs.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('pending');
    const scheduler = new JobsScheduler(
      runtimeJobs,
      new ConfigService({ NODE_ENV: 'development' }),
    );
    const handler = jobHandler({
      payload: z.object({ test: z.literal(true) }),
      execute: () => Promise.resolve(),
    });
    scheduler.register('audit_retention_cleanup', handler);
    expect(() => scheduler.register('audit_retention_cleanup', handler)).toThrow(
      'already registered',
    );
    await scheduler.tick();
    expect((await db.jobs.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('succeeded');
    const next = await fixture();
    scheduler.onModuleDestroy();
    await scheduler.tick();
    expect((await db.jobs.findUniqueOrThrow({ where: { id: next.id } })).status).toBe('pending');
  });
});
