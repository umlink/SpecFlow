import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { LabelsController } from './labels.controller.js';
import { LabelsService } from './labels.service.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  controllers: [LabelsController],
  providers: [LabelsService],
})
export class LabelsModule {}
