import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { TimesheetsController, MyTimeController } from './timesheets.controller.js';
import { TimesheetsService } from './timesheets.service.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  controllers: [TimesheetsController, MyTimeController],
  providers: [TimesheetsService],
  exports: [TimesheetsService],
})
export class TimesheetsModule {}
