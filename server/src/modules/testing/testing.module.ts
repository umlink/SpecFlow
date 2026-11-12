import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AiModule } from '../ai/ai.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TestingCasesService } from './testing-cases.service.js';
import { TestingBasisService } from './testing-basis.service.js';
import { TestingGenerationService } from './testing-generation.service.js';
import { TestingController, TestCasesController } from './testing.controller.js';

@Module({
  imports: [DatabaseModule, AccessModule, AiModule, RequirementsModule],
  controllers: [TestingController, TestCasesController],
  providers: [TestingCasesService, TestingBasisService, TestingGenerationService],
  exports: [TestingCasesService, TestingBasisService, TestingGenerationService],
})
export class TestingModule {}
