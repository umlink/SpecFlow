import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AiModule } from '../ai/ai.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TestingCasesService } from './testing-cases.service.js';
import { TestingGenerationService } from './testing-generation.service.js';
import { TestingAiContextService } from './testing-ai-context.service.js';
import { TestingImportService } from './testing-import.service.js';
import { TestingImportController } from './testing-import.controller.js';
import { TestingController, TestCasesController } from './testing.controller.js';

@Module({
  imports: [DatabaseModule, AccessModule, AiModule, RequirementsModule],
  controllers: [TestingController, TestCasesController, TestingImportController],
  providers: [
    TestingCasesService,
    TestingAiContextService,
    TestingGenerationService,
    TestingImportService,
  ],
  exports: [TestingCasesService, TestingAiContextService, TestingGenerationService],
})
export class TestingModule {}
