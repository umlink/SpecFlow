import { RequirementResourcesService } from './requirement-resources.service.js';
import { RequirementResourcesController } from './requirement-resources.controller.js';
import { RequirementPreviewController } from './requirement-preview.controller.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RequirementsService } from './requirements.service.js';
import { RequirementsController } from './requirements.controller.js';
@Module({
  imports: [DatabaseModule, AccessModule, AttachmentsModule, NotificationsModule],
  controllers: [
    RequirementsController,
    RequirementResourcesController,
    RequirementPreviewController,
  ],
  providers: [RequirementsService, RequirementResourcesService],
  exports: [RequirementsService, RequirementResourcesService],
})
export class RequirementsModule {}
