import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { TasksService } from './tasks.service.js';
import { TasksController } from './tasks.controller.js';
import { TaskTechnicalPlansService } from './task-technical-plans.service.js';
import { TaskTechnicalPlansController } from './task-technical-plans.controller.js';
@Module({
  imports: [DatabaseModule, AccessModule, AttachmentsModule, NotificationsModule],
  controllers: [TasksController, TaskTechnicalPlansController],
  providers: [TasksService, TaskTechnicalPlansService],
  exports: [TasksService, TaskTechnicalPlansService],
})
export class TasksModule {}
