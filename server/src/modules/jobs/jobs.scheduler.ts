import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { newId } from '../../common/utils/id.js';
import { JobsService } from './jobs.service.js';
import { jobTypeSchema } from './job-handler.js';
import type { JobType, RunnableJobHandler } from './job-handler.js';

const POLL_INTERVAL_MS = 1_000;
const DRAIN_BUDGET_MS = 750;
const MAX_CLAIMS_PER_TICK = 20;

@Injectable()
export class JobsScheduler implements OnModuleDestroy {
  private readonly logger = new Logger(JobsScheduler.name);
  private readonly workerId = newId();
  private readonly handlers = new Map<JobType, RunnableJobHandler>();
  private polling = false;
  private stopped = false;

  constructor(
    private readonly jobs: JobsService,
    private readonly config: ConfigService,
  ) {}

  register(type: JobType, handler: RunnableJobHandler): void {
    jobTypeSchema.parse(type);
    if (this.handlers.has(type)) throw new Error('Job handler already registered: ' + type);
    this.handlers.set(type, handler);
  }

  @Interval('mysql-job-poll', POLL_INTERVAL_MS)
  async tick(): Promise<void> {
    // Test fixtures explicitly drive JobsService. Never let a background timer
    // recover or claim their rows while assertions are in progress.
    if (this.config.get<string>('NODE_ENV') === 'test' || this.polling || this.stopped) return;
    this.polling = true;
    try {
      await this.jobs.recoverExpired();
      // Drain a bounded burst sequentially: one fast DB job per one-second tick
      // would cap two replicas below a 200k-task daily reminder window.
      const deadline = Date.now() + DRAIN_BUDGET_MS;
      for (
        let claimed = 0;
        claimed < MAX_CLAIMS_PER_TICK && !this.stopped && Date.now() < deadline;
        claimed++
      ) {
        const result = await this.jobs.runOnce(this.workerId, Object.fromEntries(this.handlers));
        if (result === 'idle' || result === 'busy') break;
      }
    } catch {
      // Payload/provider errors may contain secrets. Only emit stable metadata.
      this.logger.error({ event: 'job_poll_failed', workerId: this.workerId });
    } finally {
      this.polling = false;
    }
  }

  onModuleDestroy(): void {
    this.stopped = true;
    this.jobs.stop();
  }

  async stopAndDrain(timeoutMs?: number): Promise<boolean> {
    this.onModuleDestroy();
    return this.jobs.drain(timeoutMs);
  }
}
