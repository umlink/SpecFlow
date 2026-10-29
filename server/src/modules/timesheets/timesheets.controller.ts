import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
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
  entryResponseSchema,
  entriesListSchema,
  summaryResponseSchema,
  myTimeResponseSchema,
  timePolicyQuerySchema,
  timePolicySchema,
} from './dto/timesheets.dto.js';
const uuid = new ParseUUIDPipe({ version: '7' });
const idem = {
  name: 'Idempotency-Key',
  required: true,
  schema: { type: 'string' as const, minLength: 1, maxLength: 64 },
};
@ApiTags('timesheets')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TimesheetsController {
  constructor(private readonly timesheets: TimesheetsService) {}
  @Get('time-entries')
  @ApiOperation({ operationId: 'listTimeEntries' })
  @ApiResponse({ status: 200, standardSchema: entriesListSchema })
  @SerializeOptions({ schema: entriesListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: entriesQuerySchema }) query: z.infer<typeof entriesQuerySchema>,
  ) {
    return this.timesheets.list(actor, tid, pid, query);
  }
  @Post('time-entries')
  @ApiHeader(idem)
  @ApiOperation({ operationId: 'createTimeEntry' })
  @ApiResponse({ status: 201, standardSchema: entryResponseSchema })
  @SerializeOptions({ schema: entryResponseSchema })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Body({ schema: entryCreateSchema }) body: z.infer<typeof entryCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.timesheets.create(actor, tid, pid, body, key);
  }
  @Patch('time-entries/:entryId')
  @ApiHeader(idem)
  @ApiOperation({ operationId: 'updateTimeEntry' })
  @ApiResponse({ status: 200, standardSchema: entryResponseSchema })
  @SerializeOptions({ schema: entryResponseSchema })
  update(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Param('entryId', uuid) id: string,
    @Body({ schema: entryPatchSchema }) body: z.infer<typeof entryPatchSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.timesheets.update(actor, tid, pid, id, body, key);
  }
  @Delete('time-entries/:entryId')
  @HttpCode(204)
  @ApiHeader(idem)
  @ApiOperation({ operationId: 'deleteTimeEntry' })
  @ApiResponse({ status: 204, description: 'Time entry deleted' })
  async remove(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Param('entryId', uuid) id: string,
    @Query({ schema: entryDeleteSchema }) query: z.infer<typeof entryDeleteSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.timesheets.remove(actor, tid, pid, id, query.version, key);
  }
  @Get('time-summary')
  @ApiOperation({ operationId: 'getTimeSummary' })
  @ApiResponse({ status: 200, standardSchema: summaryResponseSchema })
  @SerializeOptions({ schema: summaryResponseSchema })
  summary(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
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
  constructor(private readonly timesheets: TimesheetsService) {}
  @Get('policy')
  @ApiOperation({ operationId: 'getTimePolicy' })
  @ApiResponse({ status: 200, standardSchema: timePolicySchema })
  @SerializeOptions({ schema: timePolicySchema })
  policy(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tenantId: string,
    @Query({ schema: timePolicyQuerySchema }) query: z.infer<typeof timePolicyQuerySchema>,
  ) {
    return this.timesheets.policy(actor, tenantId, query.projectId);
  }
  @Get()
  @ApiOperation({
    operationId: 'getMyTime',
    description:
      'Weekly grid, at most 7 inclusive calendar days. Use time-entries or time-summary for arbitrary ranges.',
  })
  @ApiResponse({ status: 200, standardSchema: myTimeResponseSchema })
  @SerializeOptions({ schema: myTimeResponseSchema })
  get(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Query({ schema: myTimeQuerySchema }) query: z.infer<typeof myTimeQuerySchema>,
  ) {
    return this.timesheets.myTime(actor, tid, query);
  }
}
