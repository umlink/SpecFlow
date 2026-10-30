import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { AiModule } from './ai.module.js';
import { AiBreakdownService } from './ai-breakdown.service.js';
import { AiBreakdownController } from './ai-breakdown.controller.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { BreakdownContextService } from './breakdown-context.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, AiModule, TasksModule, RequirementsModule],
  controllers: [AiBreakdownController],
  providers: [AiBreakdownService, BreakdownContextService],
})
export class AiBreakdownModule {}
