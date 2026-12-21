import { DeveloperSourcesController } from './developer-sources.controller.js';
import { DeveloperSourcesService } from './developer-sources.service.js';
import { DeveloperWorkItemsController } from './developer-work-items.controller.js';
import { JwtModule } from '@nestjs/jwt';
import { DeveloperSessionService } from './developer-session.service.js';
import { DeveloperRestGuard } from './developer-rest.guard.js';
import {
  DeveloperSessionController,
  DeveloperRestController,
} from './developer-rest.controller.js';
import { WorkItemsModule } from '../work-items/work-items.module.js';
import { CommentsModule } from '../comments/comments.module.js';
import { DeveloperTasksService } from './developer-tasks.service.js';
import { DeveloperPlanningService } from './developer-planning.service.js';
import { DeveloperAuthoringService } from './developer-authoring.service.js';
import { TestingModule } from '../testing/testing.module.js';
import { Module } from '@nestjs/common';
import { TimesheetsModule } from '../timesheets/timesheets.module.js';
import { DeveloperTimesheetsController } from './developer-timesheets.controller.js';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import { DeveloperContextService } from './developer-context.service.js';
import { DeveloperRequirementSyncService } from './developer-requirement-sync.service.js';
import { DeveloperTokensController } from './developer-tokens.controller.js';
import { DefectsModule } from '../defects/defects.module.js';
import { DeveloperDefectsService } from './developer-defects.service.js';
import { DeveloperGuidesService } from './developer-guides.service.js';
import {
  PlatformDeveloperGuidesController,
  TenantDeveloperGuidesController,
} from './developer-guides.controller.js';
@Module({
  imports: [
    JwtModule.register({}),
    DatabaseModule,
    AccessModule,
    RequirementsModule,
    AttachmentsModule,
    TasksModule,
    ProjectsModule,
    WorkItemsModule,
    CommentsModule,
    TestingModule,
    DefectsModule,
    TimesheetsModule,
  ],
  controllers: [
    DeveloperTimesheetsController,
    DeveloperSourcesController,
    DeveloperSessionController,
    DeveloperRestController,
    DeveloperWorkItemsController,
    DeveloperTokensController,
    PlatformDeveloperGuidesController,
    TenantDeveloperGuidesController,
  ],
  providers: [
    DeveloperSourcesService,
    DeveloperSessionService,
    DeveloperRestGuard,
    DeveloperTokensService,
    DeveloperContextService,
    DeveloperRequirementSyncService,
    DeveloperTasksService,
    DeveloperPlanningService,
    DeveloperAuthoringService,
    DeveloperDefectsService,
    DeveloperGuidesService,
  ],
})
export class DeveloperAccessModule {}
