import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { AiModule } from './ai.module.js';
import { AiWeeklyReportsController } from './ai-weekly-reports.controller.js';
import { AiWeeklyReportsService } from './ai-weekly-reports.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, AiModule, ReportsModule],
  controllers: [AiWeeklyReportsController],
  providers: [AiWeeklyReportsService],
})
export class AiWeeklyReportsModule {}
