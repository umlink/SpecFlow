import { Module } from '@nestjs/common';
import { WorkCalendarService } from './work-calendar.service.js';
import { DatabaseModule } from '../../infrastructure/database/database.module.js';
import { AccessModule } from '../access/access.module.js';
import { TimesheetsController, MyTimeController } from './timesheets.controller.js';
import { TimesheetsService } from './timesheets.service.js';
@Module({
  imports: [DatabaseModule, AccessModule],
  controllers: [TimesheetsController, MyTimeController],
  providers: [TimesheetsService, WorkCalendarService],
  exports: [TimesheetsService],
})
export class TimesheetsModule {}
