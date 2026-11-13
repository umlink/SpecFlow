import { TasksModule } from '../tasks/tasks.module.js';
import { BusinessModuleGenerationService } from './business-module-generation.service.js';
import { BusinessModuleGenerationController } from './business-module-generation.controller.js';
import { AiBreakdownController } from './ai-breakdown.controller.js';
import { AiBreakdownService } from './ai-breakdown.service.js';
import { BreakdownContextService } from './breakdown-context.service.js';
import { RequirementAssistantDraftsService } from './requirement-assistant-drafts.service.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { RequirementAnalysisController } from './requirement-analysis.controller.js';
import { RequirementAnalysisService } from './requirement-analysis.service.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AiRuntime } from '../../infrastructure/ai/ai-runtime.js';
import { AiProvider } from '../../infrastructure/ai/ai-provider.js';
import { AccessModule } from '../access/access.module.js';
import { AiController } from './ai.controller.js';
import { AiSettingsService } from './ai-settings.service.js';
import { AiService } from './ai.service.js';

@Module({
  imports: [ConfigModule, DatabaseModule, AccessModule, RequirementsModule, TasksModule],
  controllers: [
    AiController,
    RequirementAnalysisController,
    AiBreakdownController,
    BusinessModuleGenerationController,
  ],
  providers: [
    BusinessModuleGenerationService,
    AiRuntime,
    AiProvider,
    AiSettingsService,
    AiService,
    RequirementAnalysisService,
    AiBreakdownService,
    BreakdownContextService,
    RequirementAssistantDraftsService,
  ],
  exports: [AiService, AiSettingsService],
})
export class AiModule {}
