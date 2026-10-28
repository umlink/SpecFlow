import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { InsightsModule } from '../insights/insights.module.js';
import { AiModule } from './ai.module.js';
import { AiRiskAdviceController } from './ai-risk-advice.controller.js';
import { AiRiskAdviceService } from './ai-risk-advice.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, InsightsModule, AiModule],
  controllers: [AiRiskAdviceController],
  providers: [AiRiskAdviceService],
})
export class AiRiskAdviceModule {}
