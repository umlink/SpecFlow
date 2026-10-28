import { IterationExecutionService } from './iteration-execution.service.js';
import { IterationExecutionController } from './iteration-execution.controller.js';
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { IterationsController } from './iterations.controller.js';
import { IterationsService } from './iterations.service.js';
@Module({
  imports: [DatabaseModule, AccessModule, AttachmentsModule],
  controllers: [IterationsController, IterationExecutionController],
  providers: [IterationsService, IterationExecutionService],
  exports: [IterationsService],
})
export class IterationsModule {}
