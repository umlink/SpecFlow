import { Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { z } from 'zod';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { JobsScheduler } from '../jobs/jobs.scheduler.js';
import { jobHandler } from '../jobs/job-handler.js';
const payload = z.strictObject({
  before: z.iso.datetime(),
  round: z.string().max(40),
  page: z.number().int().nonnegative(),
});
@Injectable()
export class AuditRetentionService implements OnModuleInit {
  constructor(
    private readonly db: PrismaService,
    private readonly scheduler: JobsScheduler,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.scheduler.register('audit_retention_cleanup', this.handler());
  }
  @Interval('audit-retention-scan', 60000)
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
        type: 'audit_retention_cleanup',
        payloadJson: {
          before: new Date(now.getTime() - 180 * 86400000).toISOString(),
          round: day,
          page: 0,
        },
        dedupeKey: 'audit.retention.' + day + '.0',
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
          const before = new Date(
            Math.min(new Date(input.before).getTime(), Date.now() - 180 * 86400000),
          );
          const rows = z
            .array(z.object({ id: z.string() }))
            .parse(
              await tx.$queryRaw`SELECT id FROM audit_logs WHERE created_at<${before} ORDER BY created_at,id LIMIT 1000 FOR UPDATE SKIP LOCKED`,
            );
          if (rows.length)
            await tx.auditLogs.deleteMany({
              where: { id: { in: rows.map((row) => row.id) }, createdAt: { lt: before } },
            });
          if (rows.length === 1000)
            await tx.jobs.createMany({
              skipDuplicates: true,
              data: {
                id: newId(),
                type: 'audit_retention_cleanup',
                status: 'pending',
                runAt: new Date(),
                payloadJson: { ...input, page: input.page + 1 },
                dedupeKey: 'audit.retention.' + input.round + '.' + (input.page + 1),
              },
            });
        }),
    });
  }
}
