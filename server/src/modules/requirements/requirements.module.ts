import { RequirementPreviewService } from './requirement-preview.service.js';
import { RequirementResourcesService } from './requirement-resources.service.js';
import { BusinessModulesService } from './business-modules.service.js';
import { BusinessModulesController } from './business-modules.controller.js';
import { RequirementResourcesController } from './requirement-resources.controller.js';
import { RequirementPreviewController } from './requirement-preview.controller.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { RequirementChangesService } from './requirement-changes.service.js';
import { RequirementsService } from './requirements.service.js';
import { RequirementsController } from './requirements.controller.js';
@Module({
  imports: [DatabaseModule, AccessModule, AttachmentsModule, NotificationsModule, JobsModule],
  controllers: [
    BusinessModulesController,
    RequirementsController,
    RequirementResourcesController,
    RequirementPreviewController,
  ],
  providers: [
    RequirementPreviewService,
    RequirementsService,
    RequirementResourcesService,
    BusinessModulesService,
    RequirementChangesService,
  ],
  exports: [
    RequirementsService,
    RequirementResourcesService,
    BusinessModulesService,
    RequirementChangesService,
  ],
})
export class RequirementsModule {}
