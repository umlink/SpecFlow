import { CommentsModule } from '../comments/comments.module.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { WorkItemCommandsService } from './work-item-commands.service.js';
import {
  RequirementCommandsController,
  TaskCommandsController,
} from './work-item-commands.controller.js';
@Module({
  imports: [
    DatabaseModule,
    AccessModule,
    AttachmentsModule,
    NotificationsModule,
    RequirementsModule,
    TasksModule,
    CommentsModule,
  ],
  providers: [WorkItemCommandsService],
  exports: [WorkItemCommandsService],
  controllers: [RequirementCommandsController, TaskCommandsController],
})
export class WorkItemsModule {}
