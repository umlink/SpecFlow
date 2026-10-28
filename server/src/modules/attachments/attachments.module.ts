import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { StorageProvider } from '../../infrastructure/storage/storage.provider.js';
import { QiniuStorage } from '../../infrastructure/storage/qiniu.storage.js';
import { AccessModule } from '../access/access.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { AttachmentsController } from './attachments.controller.js';
import { AttachmentsService } from './attachments.service.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AccessModule, JobsModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService, { provide: StorageProvider, useClass: QiniuStorage }],
  exports: [AttachmentsService],
})
export class AttachmentsModule {}
