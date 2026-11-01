import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { DefectsController } from './defects.controller.js';
import { DefectsService } from './defects.service.js';

@Module({
  imports: [DatabaseModule, AccessModule, NotificationsModule, AttachmentsModule],
  controllers: [DefectsController],
  providers: [DefectsService],
  exports: [DefectsService],
})
export class DefectsModule {}
