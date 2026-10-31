import { IdempotencyRetentionService } from './idempotency-retention.service.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JobsScheduler } from './jobs.scheduler.js';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [DatabaseModule, ConfigModule],
  providers: [JobsService, JobsScheduler, IdempotencyRetentionService],
  exports: [JobsService, JobsScheduler],
})
export class JobsModule {}
