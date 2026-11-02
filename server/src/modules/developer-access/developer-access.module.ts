import { WorkItemsModule } from '../work-items/work-items.module.js';
import { CommentsModule } from '../comments/comments.module.js';
import { DeveloperTasksService } from './developer-tasks.service.js';
import { DeveloperPlanningService } from './developer-planning.service.js';
import { DeveloperTestingService } from './developer-testing.service.js';
import { TestingModule } from '../testing/testing.module.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import { DeveloperContextService } from './developer-context.service.js';
import { DeveloperTokensController } from './developer-tokens.controller.js';
import { McpController } from './mcp.controller.js';
import { DefectsModule } from '../defects/defects.module.js';
import { DeveloperDefectsService } from './developer-defects.service.js';
import { DeveloperGuidesService } from './developer-guides.service.js';
import {
  PlatformDeveloperGuidesController,
  TenantDeveloperGuidesController,
} from './developer-guides.controller.js';
@Module({
  imports: [
    DatabaseModule,
    AccessModule,
    RequirementsModule,
    TasksModule,
    WorkItemsModule,
    CommentsModule,
    TestingModule,
    DefectsModule,
  ],
  controllers: [
    DeveloperTokensController,
    McpController,
    PlatformDeveloperGuidesController,
    TenantDeveloperGuidesController,
  ],
  providers: [
    DeveloperTokensService,
    DeveloperContextService,
    DeveloperTasksService,
    DeveloperPlanningService,
    DeveloperTestingService,
    DeveloperDefectsService,
    DeveloperGuidesService,
  ],
})
export class DeveloperAccessModule {}
