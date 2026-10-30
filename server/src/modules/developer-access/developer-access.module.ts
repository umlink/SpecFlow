import { WorkItemsModule } from '../work-items/work-items.module.js';
import { CommentsModule } from '../comments/comments.module.js';
import { DeveloperTasksService } from './developer-tasks.service.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import { DeveloperContextService } from './developer-context.service.js';
import { DeveloperTokensController } from './developer-tokens.controller.js';
import { McpController } from './mcp.controller.js';
@Module({
  imports: [
    DatabaseModule,
    AccessModule,
    RequirementsModule,
    TasksModule,
    WorkItemsModule,
    CommentsModule,
  ],
  controllers: [DeveloperTokensController, McpController],
  providers: [DeveloperTokensService, DeveloperContextService, DeveloperTasksService],
})
export class DeveloperAccessModule {}
