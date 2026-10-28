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
  imports: [ConfigModule, DatabaseModule, AccessModule],
  controllers: [AiController],
  providers: [AiRuntime, AiProvider, AiSettingsService, AiService],
  exports: [AiService, AiSettingsService],
})
export class AiModule {}
