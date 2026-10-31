import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { z } from 'zod';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { JobsScheduler } from './jobs.scheduler.js';
import { jobHandler } from './job-handler.js';
const payload = z.strictObject({
  before: z.iso.datetime(),
  round: z.string().max(40),
  page: z.number().int().nonnegative(),
});
@Injectable()
export class IdempotencyRetentionService implements OnModuleInit {
  constructor(
    private readonly db: PrismaService,
    private readonly scheduler: JobsScheduler,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.scheduler.register('idempotency_retention_cleanup', this.handler());
  }
  @Interval('idempotency-retention-scan', 60000)
  async tick() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    await this.enqueue(new Date());
  }
  async enqueue(now: Date) {
    const day = now.toISOString().slice(0, 10);
    await this.db.jobs.createMany({
      skipDuplicates: true,
      data: {
        id: newId(),
        type: 'idempotency_retention_cleanup',
        payloadJson: {
          before: now.toISOString(),
          round: day,
          page: 0,
        },
        dedupeKey: 'idempotency.retention.' + day + '.0',
        runAt: now,
        status: 'pending',
      },
    });
  }
  handler() {
    return jobHandler({
      payload,
      execute: (input) =>
        Promise.resolve(async (tx) => {
          const before = new Date(Math.min(new Date(input.before).getTime(), Date.now()));
          const rows = z
            .array(z.object({ id: z.string() }))
            .parse(
              await tx.$queryRaw`SELECT id FROM idempotency_keys WHERE expires_at<=${before} ORDER BY expires_at,id LIMIT 1000 FOR UPDATE SKIP LOCKED`,
            );
          if (rows.length)
            await tx.idempotencyKeys.deleteMany({
              where: { id: { in: rows.map((row) => row.id) }, expiresAt: { lte: before } },
            });
          if (rows.length === 1000)
            await tx.jobs.createMany({
              skipDuplicates: true,
              data: {
                id: newId(),
                type: 'idempotency_retention_cleanup',
                status: 'pending',
                runAt: new Date(),
                payloadJson: { ...input, page: input.page + 1 },
                dedupeKey: 'idempotency.retention.' + input.round + '.' + (input.page + 1),
              },
            });
        }),
    });
  }
}
