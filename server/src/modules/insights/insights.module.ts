import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { InsightsController } from './insights.controller.js';
import { WorkbenchSearchController } from './workbench-search.controller.js';
import { WorkbenchSearchService } from './workbench-search.service.js';
import { InsightsService } from './insights.service.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  controllers: [InsightsController, WorkbenchSearchController],
  providers: [InsightsService, WorkbenchSearchService],
  exports: [InsightsService],
})
export class InsightsModule {}
