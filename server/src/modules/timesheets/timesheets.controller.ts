import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { TimesheetsService } from './timesheets.service.js';
import {
  entryCreateSchema,
  entryPatchSchema,
  entryDeleteSchema,
  entriesQuerySchema,
  summaryQuerySchema,
  myTimeQuerySchema,
  myTimeSummaryQuerySchema,
  myDayQuerySchema,
  myDayEntriesSchema,
  entryResponseSchema,
  entriesListSchema,
  summaryResponseSchema,
  myTimeResponseSchema,
  myTimeSummaryResponseSchema,
  myTimeRowsResponseSchema,
  timePolicyQuerySchema,
  timePolicySchema,
} from './dto/timesheets.dto.js';
import { WorkCalendarService } from './work-calendar.service.js';
import { workCalendarQuerySchema, workCalendarResponseSchema } from './dto/work-calendar.dto.js';
const entryParams = projectScopeParams.extend({ entryId: uuidV7PathSchema });

@ApiTags('timesheets')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TimesheetsController {
  constructor(private readonly timesheets: TimesheetsService) {}
  @Get('time-entries')
  @ApiEndpoint({ operationId: 'listTimeEntries', status: 200, response: entriesListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: entriesQuerySchema }) query: z.infer<typeof entriesQuerySchema>,
  ) {
    return this.timesheets.list(actor, tid, pid, query);
  }
  @Post('time-entries')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'createTimeEntry', status: 200, response: entryResponseSchema })
  create(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Body({ schema: entryCreateSchema }) body: z.infer<typeof entryCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.timesheets.create(actor, tid, pid, body, key);
  }
  @Patch('time-entries/:entryId')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'updateTimeEntry', status: 200, response: entryResponseSchema })
  update(
    @CurrentActor() actor: Actor,
    @Param({ schema: entryParams })
    { tenantId: tid, projectId: pid, entryId: id }: z.infer<typeof entryParams>,
    @Body({ schema: entryPatchSchema }) body: z.infer<typeof entryPatchSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.timesheets.update(actor, tid, pid, id, body, key);
  }
  @Delete('time-entries/:entryId')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'deleteTimeEntry',
    status: 204,
    responseDescription: 'Time entry deleted',
  })
  async remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: entryParams })
    { tenantId: tid, projectId: pid, entryId: id }: z.infer<typeof entryParams>,
    @Query({ schema: entryDeleteSchema }) query: z.infer<typeof entryDeleteSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.timesheets.remove(actor, tid, pid, id, query.version, key);
  }
  @Get('time-summary')
  @ApiEndpoint({ operationId: 'getTimeSummary', status: 200, response: summaryResponseSchema })
  summary(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: summaryQuerySchema }) query: z.infer<typeof summaryQuerySchema>,
  ) {
    return this.timesheets.summary(actor, tid, pid, query);
  }
}
@ApiTags('timesheets')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/my-time')
export class MyTimeController {
  constructor(
    private readonly timesheets: TimesheetsService,
    private readonly calendar: WorkCalendarService,
  ) {}
  @Get('calendar')
  @ApiEndpoint({
    operationId: 'getMyWorkCalendar',
    status: 200,
    response: workCalendarResponseSchema,
  })
  calendarDays(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tenantId: string,
    @Query({ schema: workCalendarQuerySchema }) query: z.infer<typeof workCalendarQuerySchema>,
  ) {
    return this.calendar.range(actor, tenantId, query);
  }
  @Get('policy')
  @ApiEndpoint({ operationId: 'getTimePolicy', status: 200, response: timePolicySchema })
  policy(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tenantId: string,
    @Query({ schema: timePolicyQuerySchema }) query: z.infer<typeof timePolicyQuerySchema>,
  ) {
    return this.timesheets.policy(actor, tenantId, query.projectId);
  }
  @Get('summary')
  @ApiEndpoint({
    operationId: 'getMyTimeSummary',
    description: 'Personal totals over 1–7 inclusive days or one complete calendar month.',
    status: 200,
    response: myTimeSummaryResponseSchema,
  })
  summary(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: myTimeSummaryQuerySchema }) query: z.infer<typeof myTimeSummaryQuerySchema>,
  ) {
    return this.timesheets.myTimeSummary(actor, tid, query);
  }
  @Get('entries')
  @ApiEndpoint({ operationId: 'listMyDayEntries', status: 200, response: myDayEntriesSchema })
  entries(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: myDayQuerySchema }) query: z.infer<typeof myDayQuerySchema>,
  ) {
    return this.timesheets.myDayEntries(actor, tid, query);
  }
  @Get('rows')
  @ApiEndpoint({
    operationId: 'getMyTimeRows',
    description: 'Weekly work rows, at most 7 inclusive calendar days.',
    status: 200,
    response: myTimeRowsResponseSchema,
  })
  rows(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: myTimeQuerySchema }) query: z.infer<typeof myTimeQuerySchema>,
  ) {
    return this.timesheets.myTimeRows(actor, tid, query);
  }
  @Get()
  @ApiEndpoint({
    operationId: 'getMyTime',
    description:
      'Weekly grid, at most 7 inclusive calendar days. Use time-entries or time-summary for arbitrary ranges.',
    status: 200,
    response: myTimeResponseSchema,
  })
  get(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: myTimeQuerySchema }) query: z.infer<typeof myTimeQuerySchema>,
  ) {
    return this.timesheets.myTime(actor, tid, query);
  }
}
