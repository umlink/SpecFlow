import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { ExportsService } from './exports.service.js';
import { ExportsController } from './exports.controller.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  controllers: [ExportsController],
  providers: [ExportsService],
  exports: [ExportsService],
})
export class ExportsModule {}
