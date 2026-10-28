import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { AuditController } from './audit.controller.js';
import { AuditService } from './audit.service.js';
import { AuditRetentionService } from './audit-retention.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, JobsModule, ConfigModule],
  controllers: [AuditController],
  providers: [AuditService, AuditRetentionService],
})
export class AuditModule {}
