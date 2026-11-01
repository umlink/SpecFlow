import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { installEnvelopePayloadReader } from './support/envelope.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Controller, Get, Param } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Prisma } from '@prisma/client';
import { LoggerModule } from 'nestjs-pino';
import { z } from 'zod';
import { ProblemFilter } from '../src/common/filters/problem.filter.js';
import { BusinessError } from '../src/common/errors/business-error.js';
import { dbTransaction } from '../src/common/utils/db-transaction.js';
import { newId } from '../src/common/utils/id.js';
import { setupApp } from '../src/bootstrap/setup-app.js';
import { testDatabase } from './support/database.js';

// Test-only HTTP routes inject errors into the real filter; these routes do not cause DB faults.
@Controller('transaction-probe')
class ProbeController {
  @Get(':kind')
  fail(@Param('kind') kind: string): never {
    if (kind === 'version') throw new BusinessError(409, 'VERSION_CONFLICT');
    if (kind === 'forbidden') throw new BusinessError(403, 'FORBIDDEN');
    const faults: Record<string, { code: string; native?: string | number }> = {
      deadlock: { code: 'P2010', native: '1213' },
      lockWait: { code: 'P2010', native: 1205 },
      conflict: { code: 'P2034' },
      conditionalWrite: { code: 'P2025' },
      timeout: { code: 'P2010', native: '3024' },
      unrelated: { code: 'P2010', native: '1064' },
    };
    const fault = faults[kind];
    if (!fault) throw new BusinessError(404, 'NOT_FOUND');
    throw new Prisma.PrismaClientKnownRequestError('Private SQL and parameters', {
      code: fault.code,
      clientVersion: '6.19.3',
      ...(fault.native === undefined ? {} : { meta: { code: fault.native } }),
    });
  }
}
const db = testDatabase();
const ids: string[] = [];
let app: NestFastifyApplication;
beforeAll(async () => {
  const module = await Test.createTestingModule({
    imports: [LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false } })],
    controllers: [ProbeController],
    providers: [
      { provide: ConfigService, useValue: new ConfigService({ NODE_ENV: 'test' }) },
      { provide: APP_FILTER, useClass: ProblemFilter },
    ],
  }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    logger: false,
  });
  await setupApp(app);

  installEnvelopePayloadReader(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => {
  await db.auditLogs.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
  await app.close();
});
async function row() {
  const id = newId();
  ids.push(id);
  await db.auditLogs.create({
    data: {
      id,
      action: 'test.db-transaction',
      objectType: 'transaction-probe',
      result: 'success',
      metadata: { value: 0 },
    },
  });
  return id;
}

describe('bounded DB retries and stable HTTP conflicts', () => {
  it('recovers a real MySQL deadlock with fresh tx and atomic writes', async () => {
    const a = await row(),
      b = await row();
    let unlocked: (() => void) | undefined;
    const barrier = new Promise<void>((resolve) => {
      unlocked = resolve;
    });
    let locks = 0;
    const attempts = [0, 0];
    const change = (index: number, first: string, second: string) =>
      dbTransaction(db, async (tx) => {
        attempts[index] = (attempts[index] ?? 0) + 1;
        await tx.$queryRaw`SELECT id FROM audit_logs WHERE id=${first} FOR UPDATE`;
        if (attempts[index] === 1) {
          locks++;
          if (locks === 2) unlocked?.();
          await barrier;
        }
        await tx.$queryRaw`SELECT id FROM audit_logs WHERE id=${second} FOR UPDATE`;
        await tx.$executeRaw`UPDATE audit_logs SET metadata=JSON_SET(metadata,'$.value',CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.value')) AS UNSIGNED)+1) WHERE id IN (${a},${b})`;
      });
    // Opposite row order deliberately creates an InnoDB cycle; no injected Prisma errors here.
    await Promise.all([change(0, a, b), change(1, b, a)]);
    expect(attempts.reduce((sum, value) => sum + value, 0)).toBe(3);
    for (const id of [a, b]) {
      const persisted = await db.auditLogs.findUniqueOrThrow({ where: { id } });
      expect(z.object({ value: z.number() }).parse(persisted.metadata).value).toBe(2);
    }
  });
  it('rolls back all writes when injected engine conflicts exhaust the limit', async () => {
    let attempts = 0;
    const own: string[] = [];
    const error = new Prisma.PrismaClientKnownRequestError('Injected lock wait timeout', {
      code: 'P2010',
      clientVersion: '6.19.3',
      meta: { code: 1205 },
    });
    await expect(
      dbTransaction(db, async (tx) => {
        attempts++;
        const id = newId();
        ids.push(id);
        own.push(id);
        await tx.auditLogs.create({
          data: {
            id,
            action: 'test.db-transaction',
            objectType: 'transaction-probe',
            result: 'success',
            metadata: { attempts },
          },
        });
        throw error;
      }),
    ).rejects.toBe(error);
    expect(attempts).toBe(3);
    expect(await db.auditLogs.count({ where: { id: { in: own } } })).toBe(0);
  });
  it.each([
    ['deadlock', 409, errorCodeNumbers.STATE_CONFLICT],
    ['lockWait', 409, errorCodeNumbers.STATE_CONFLICT],
    ['conflict', 409, errorCodeNumbers.STATE_CONFLICT],
    ['conditionalWrite', 409, errorCodeNumbers.STATE_CONFLICT],
    ['version', 409, errorCodeNumbers.VERSION_CONFLICT],
    ['forbidden', 403, errorCodeNumbers.FORBIDDEN],
    ['timeout', 504, errorCodeNumbers.QUERY_TIMEOUT],
    ['unrelated', 500, errorCodeNumbers.INTERNAL_ERROR],
  ])('maps injected %s errors through the error envelope', async (kind, status, code) => {
    const response = await app.inject({ method: 'GET', url: '/api/transaction-probe/' + kind });
    expect(response.statusCode).toBe(status);
    expect(response.headers['content-type']).toContain('application/json');
    const body = z
      .object({
        code: z.number(),
        data: z.null(),
        message: z.string(),
        success: z.literal(false),
        requestId: z.string().min(1),
      })
      .parse(response.json<unknown>());
    expect(body).toMatchObject({ code });
    expect(response.body).not.toContain('Private SQL');
    expect(response.body).not.toContain('P2010');
    expect(response.body).not.toContain('P2025');
    expect(response.body).not.toContain('1213');
    expect(response.body).not.toContain('1205');
  });
});
