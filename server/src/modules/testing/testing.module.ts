import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { RequirementsModule } from '../requirements/requirements.module.js';
import { TestingCasesService } from './testing-cases.service.js';
import { TestingImportService } from './testing-import.service.js';
import { TestingImportController } from './testing-import.controller.js';
import { TestingController, TestCasesController } from './testing.controller.js';

@Module({
  imports: [DatabaseModule, AccessModule, RequirementsModule],
  controllers: [TestingController, TestCasesController, TestingImportController],
  providers: [TestingCasesService, TestingImportService],
  exports: [TestingCasesService],
})
export class TestingModule {}
