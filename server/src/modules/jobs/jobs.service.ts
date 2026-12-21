import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { jobTypeSchema } from './job-handler.js';
import type { JobType, JobCommit, RunnableJobHandler } from './job-handler.js';

const DEFAULT_DRAIN_TIMEOUT_MS = 10_000;
const MAX_DRAIN_TIMEOUT_MS = 60_000;
const DEFAULT_LEASE_MS = 30_000;
const MIN_LEASE_MS = 100;
const MAX_LEASE_MS = 300_000;
const DEFAULT_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 3_600_000;

const claimedSchema = z.object({
  id: z.string(),
  type: jobTypeSchema,
  payloadJson: z.unknown(),
  runToken: z.string(),
  leaseExpiresAt: z.date(),
  attempts: z.number().int(),
  maxAttempts: z.number().int(),
});
export type ClaimedJob = z.infer<typeof claimedSchema>;
class LeaseLost extends Error {}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);
  private busy = false;
  private stopping = false;
  private readonly idleWaiters = new Set<() => void>();

  constructor(private readonly db: PrismaService) {}

  stop(): void {
    this.stopping = true;
    this.notifyIdle();
  }

  async drain(timeoutMs = DEFAULT_DRAIN_TIMEOUT_MS): Promise<boolean> {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > MAX_DRAIN_TIMEOUT_MS) {
      throw new Error('Invalid job drain timeout.');
    }
    this.stop();
    if (!this.busy) return true;
    return new Promise<boolean>((resolve) => {
      const state: { timer?: ReturnType<typeof setTimeout> } = {};
      const onIdle = () => {
        if (state.timer) clearTimeout(state.timer);
        resolve(true);
      };
      this.idleWaiters.add(onIdle);
      state.timer = setTimeout(() => {
        this.idleWaiters.delete(onIdle);
        resolve(false);
      }, timeoutMs);
      state.timer.unref();
    });
  }

  private notifyIdle(): void {
    if (this.busy) return;
    for (const resolve of this.idleWaiters) resolve();
    this.idleWaiters.clear();
  }

  // One pending row per free slot; no claim-ahead queue. Lease uses DB time.
  async claimOne(
    workerId: string,
    types: readonly JobType[],
    leaseMs = DEFAULT_LEASE_MS,
  ): Promise<ClaimedJob | null> {
    if (
      !workerId ||
      workerId.length > 64 ||
      !Number.isInteger(leaseMs) ||
      leaseMs < MIN_LEASE_MS ||
      leaseMs > MAX_LEASE_MS
    ) {
      throw new Error('Invalid job worker or lease configuration.');
    }
    if (types.length === 0) return null;
    types.forEach((type) => jobTypeSchema.parse(type));
    return this.db.$transaction(
      async (tx) => {
        const rows = z.array(z.object({ id: z.string() })).parse(
          await tx.$queryRaw`
        SELECT id FROM jobs
        WHERE status='pending' AND run_at <= UTC_TIMESTAMP(3) AND attempts < max_attempts
          AND type IN (${Prisma.join(types)})
        ORDER BY run_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
      `,
        );
        const row = rows[0];
        if (!row) return null;
        const token = newId();
        await tx.$executeRaw`UPDATE jobs SET status='running',locked_by=${workerId},
        locked_at=UTC_TIMESTAMP(3),run_token=${token},
        lease_expires_at=TIMESTAMPADD(MICROSECOND,${leaseMs * 1000},UTC_TIMESTAMP(3)),
        attempts=attempts+1,updated_at=UTC_TIMESTAMP(3) WHERE id=${row.id}`;
        return claimedSchema.parse(
          await tx.jobs.findUniqueOrThrow({
            where: { id: row.id },
            select: {
              id: true,
              type: true,
              payloadJson: true,
              runToken: true,
              leaseExpiresAt: true,
              attempts: true,
              maxAttempts: true,
            },
          }),
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async complete(job: Pick<ClaimedJob, 'id' | 'runToken'>, commit?: JobCommit): Promise<boolean> {
    try {
      await this.db.$transaction(async (tx) => {
        // Business scope locks precede the jobs row. A failed final CAS rolls
        // back ALL callback writes, even if a new worker acquired the lease.
        if (commit) await commit(tx);
        const updated = await tx.$executeRaw`UPDATE jobs SET status='succeeded',
          locked_by=NULL,locked_at=NULL,lease_expires_at=NULL,last_error=NULL,
          updated_at=UTC_TIMESTAMP(3)
          WHERE id=${job.id} AND status='running' AND run_token=${job.runToken}
            AND lease_expires_at > UTC_TIMESTAMP(3)`;
        if (updated !== 1) throw new LeaseLost();
      });
      return true;
    } catch (error) {
      if (error instanceof LeaseLost) return false;
      throw error;
    }
  }

  async fail(
    job: Pick<ClaimedJob, 'id' | 'runToken'>,
    errorCode = 'HANDLER_FAILED',
    retryMs = DEFAULT_RETRY_DELAY_MS,
  ): Promise<boolean> {
    if (
      !/^[A-Z_]{1,64}$/.test(errorCode) ||
      !Number.isInteger(retryMs) ||
      retryMs < 0 ||
      retryMs > MAX_RETRY_DELAY_MS
    ) {
      throw new Error('Invalid job retry configuration.');
    }
    const updated = await this.db.$executeRaw`UPDATE jobs SET
      status=IF(attempts >= max_attempts,'failed','pending'),
      run_at=TIMESTAMPADD(MICROSECOND,${retryMs * 1000},UTC_TIMESTAMP(3)),
      locked_by=NULL,locked_at=NULL,run_token=NULL,lease_expires_at=NULL,
      last_error=${errorCode},updated_at=UTC_TIMESTAMP(3)
      WHERE id=${job.id} AND status='running' AND run_token=${job.runToken}
        AND lease_expires_at > UTC_TIMESTAMP(3)`;
    return updated === 1;
  }

  async recoverExpired(): Promise<number> {
    // The idle poll needs no transaction. Only the locking read below can authorize recovery.
    const expired = await this.db.$queryRaw<unknown[]>`
      SELECT 1 FROM jobs WHERE status='running' AND lease_expires_at <= UTC_TIMESTAMP(3) LIMIT 1`;
    if (!expired.length) return 0;
    return this.db.$transaction(
      async (tx) => {
        const rows = z.array(z.object({ id: z.string() })).parse(
          await tx.$queryRaw`
        SELECT id FROM jobs WHERE status='running' AND lease_expires_at <= UTC_TIMESTAMP(3)
        ORDER BY lease_expires_at,id LIMIT 50 FOR UPDATE SKIP LOCKED
      `,
        );
        if (rows.length === 0) return 0;
        return tx.$executeRaw`UPDATE jobs SET status=IF(attempts >= max_attempts,'failed','pending'),
        run_at=UTC_TIMESTAMP(3),locked_by=NULL,locked_at=NULL,run_token=NULL,
        lease_expires_at=NULL,last_error='LEASE_EXPIRED',updated_at=UTC_TIMESTAMP(3)
        WHERE id IN (${Prisma.join(rows.map((row) => row.id))})`;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async failResult(
    job: ClaimedJob,
    errorCode: string,
  ): Promise<'lost' | 'failed' | 'retry'> {
    if (!(await this.fail(job, errorCode))) return 'lost';
    if (job.attempts >= job.maxAttempts) return 'failed';
    return 'retry';
  }

  // @nestjs/schedule may call this method later. No timer or network transaction here.
  async runOnce(
    workerId: string,
    handlers: Partial<Record<JobType, RunnableJobHandler>>,
    leaseMs = DEFAULT_LEASE_MS,
  ): Promise<'busy' | 'idle' | 'succeeded' | 'retry' | 'failed' | 'lost'> {
    if (this.busy || this.stopping) return 'busy';
    this.busy = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const types = Object.keys(handlers).map((type) => jobTypeSchema.parse(type));
      const job = await this.claimOne(workerId, types, leaseMs);
      if (!job) return 'idle';
      const handler = handlers[job.type];
      if (!handler) return await this.failResult(job, 'HANDLER_MISSING');
      this.logger.log({
        jobId: job.id,
        runToken: job.runToken,
        attemptNo: job.attempts,
        event: 'execute',
      });
      const controller = new AbortController();
      timer = setTimeout(
        () => controller.abort(),
        Math.max(0, job.leaseExpiresAt.getTime() - Date.now()),
      );
      try {
        const commit = await handler.run(job.payloadJson, {
          id: job.id,
          runToken: job.runToken,
          signal: controller.signal,
        });
        const completed = await this.complete(job, commit || undefined);
        this.logger.log({
          jobId: job.id,
          runToken: job.runToken,
          attemptNo: job.attempts,
          event: completed ? 'succeeded' : 'lease_lost',
        });
        return completed ? 'succeeded' : 'lost';
      } catch {
        // Handler errors may contain URLs/credentials/payload; store only stable codes.
        this.logger.warn({
          jobId: job.id,
          runToken: job.runToken,
          attemptNo: job.attempts,
          event: controller.signal.aborted ? 'timeout' : 'handler_failed',
        });
        return await this.failResult(
          job,
          controller.signal.aborted ? 'EXECUTION_TIMEOUT' : 'HANDLER_FAILED',
        );
      }
    } finally {
      if (timer) clearTimeout(timer);
      // Await actual handler settlement, not Promise.race: an ignored AbortSignal
      // must not free the slot while the external request is still running.
      this.busy = false;
      this.notifyIdle();
    }
  }
}
