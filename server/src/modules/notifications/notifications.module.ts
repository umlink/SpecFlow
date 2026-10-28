import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationReadsService } from './notification-reads.service.js';
import { RemindersService } from './reminders.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, JobsModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationReadsService, RemindersService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
