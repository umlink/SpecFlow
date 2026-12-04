import { Body, Controller, Header, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { Public } from '../identity/public.js';
import { TimesheetsService } from '../timesheets/timesheets.service.js';
import {
  timeReportDay,
  timeReportQuery,
  timeReportResult,
  timeReportSubmit,
} from '../timesheets/dto/time-reports.dto.js';
import { DeveloperRestGuard } from './developer-rest.guard.js';

@ApiTags('developer-rest')
@ApiBearerAuth()
@ApiErrors()
@Public()
@UseGuards(DeveloperRestGuard)
@Controller('developer/timesheets/day')
export class DeveloperTimesheetsController {
  constructor(private readonly timesheets: TimesheetsService) {}
  private tenant(actor: Actor): string {
    if (!actor.tenantId || !actor.personalTokenId) throw new BusinessError(401, 'AUTH_REQUIRED');
    return actor.tenantId;
  }
  @Post('query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerTimeReportDay', status: 200, response: timeReportDay })
  query(
    @CurrentActor() actor: Actor,
    @Body({ schema: timeReportQuery }) input: z.infer<typeof timeReportQuery>,
  ) {
    const tenantId = this.tenant(actor);
    return runHeavyQuery(tenantId, () => this.timesheets.reportDay(actor, tenantId, input));
  }
  @Post('submit')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerSubmitTimeReport',
    status: 200,
    response: timeReportResult,
  })
  submit(
    @CurrentActor() actor: Actor,
    @Body({ schema: timeReportSubmit }) input: z.infer<typeof timeReportSubmit>,
  ) {
    return this.timesheets.submitReport(actor, this.tenant(actor), input);
  }
}
