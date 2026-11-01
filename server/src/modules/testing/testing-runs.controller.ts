import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectItemParams, projectScopeParams } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { TestingRunsService } from './testing-runs.service.js';
import { TestingClarificationsService } from './testing-clarifications.service.js';
import * as runs from './dto/testing-runs.dto.js';

const runIdParams = projectScopeParams.extend({ runId: z.uuid() });
const itemParams = runIdParams.extend({ itemId: z.uuid() });
const caseIdParams = projectScopeParams.extend({ caseId: z.uuid() });
const issueParams = caseIdParams.extend({ issueId: z.uuid() });

@ApiBearerAuth()
@ApiTags('testing')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TestingRunsController {
  constructor(
    private readonly runs: TestingRunsService,
    private readonly clarifications: TestingClarificationsService,
  ) {}

  @Post('requirements/:id/test-runs')
  @ApiEndpoint({
    operationId: 'createTestRun',
    status: 200,
    response: z.strictObject({
      runId: z.uuid(),
      status: runs.runStatus,
    }),
  })
  @ApiIdempotencyHeader()
  createTestRun(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId }: z.infer<typeof projectItemParams>,
    @Body({ schema: runs.runCreate }) body: z.infer<typeof runs.runCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.runs.create(actor, tenantId, projectId, body, key);
  }

  @Get('test-runs')
  @ApiEndpoint({ operationId: 'listTestRuns', status: 200, response: runs.runList })
  listTestRuns(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: runs.runQuery }) query: z.infer<typeof runs.runQuery>,
  ) {
    return this.runs.list(actor, tenantId, projectId, query);
  }

  @Get('test-runs/:runId')
  @ApiEndpoint({ operationId: 'getTestRun', status: 200, response: runs.runDetail })
  getTestRun(
    @CurrentActor() actor: Actor,
    @Param({ schema: runIdParams })
    { tenantId, projectId, runId }: z.infer<typeof runIdParams>,
  ) {
    return this.runs.get(actor, tenantId, projectId, runId);
  }

  @Post('test-runs/:runId/start')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'startTestRun',
    status: 200,
    response: z.strictObject({ status: runs.runStatus, version: z.number().int() }),
  })
  startTestRun(
    @CurrentActor() actor: Actor,
    @Param({ schema: runIdParams }) { tenantId, projectId, runId }: z.infer<typeof runIdParams>,
    @Body({ schema: runs.runStart }) body: z.infer<typeof runs.runStart>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.runs.start(actor, tenantId, projectId, runId, body, key);
  }

  @Post('test-runs/:runId/finish')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'finishTestRun',
    status: 200,
    response: z.strictObject({ status: runs.runStatus, version: z.number().int() }),
  })
  finishTestRun(
    @CurrentActor() actor: Actor,
    @Param({ schema: runIdParams }) { tenantId, projectId, runId }: z.infer<typeof runIdParams>,
    @Body({ schema: runs.runFinish }) body: z.infer<typeof runs.runFinish>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.runs.finish(actor, tenantId, projectId, runId, body, key);
  }

  @Post('test-runs/:runId/cancel')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'cancelTestRun',
    status: 200,
    response: z.strictObject({ status: runs.runStatus, version: z.number().int() }),
  })
  cancelTestRun(
    @CurrentActor() actor: Actor,
    @Param({ schema: runIdParams }) { tenantId, projectId, runId }: z.infer<typeof runIdParams>,
    @Body({ schema: runs.runCancel }) body: z.infer<typeof runs.runCancel>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.runs.cancel(actor, tenantId, projectId, runId, body, key);
  }

  @Post('test-runs/:runId/items/:itemId/human-result')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'submitHumanTestResult',
    status: 200,
    response: z.strictObject({ status: runs.itemStatus, version: z.number().int() }),
  })
  submitHumanResult(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams })
    { tenantId, projectId, runId, itemId }: z.infer<typeof itemParams>,
    @Body({ schema: runs.itemResultHuman }) body: z.infer<typeof runs.itemResultHuman>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.runs.reportResult(actor, tenantId, projectId, runId, itemId, body, key);
  }

  // --- clarifications ---

  @Get('test-cases/:caseId/clarifications')
  @ApiEndpoint({
    operationId: 'listTestCaseClarifications',
    status: 200,
    response: runs.clarificationList,
  })
  listClarifications(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
  ) {
    return this.clarifications.listByCase(actor, tenantId, projectId, caseId);
  }

  @Post('test-cases/:caseId/clarifications')
  @ApiEndpoint({
    operationId: 'createTestCaseClarification',
    status: 200,
    response: runs.clarificationResponse,
  })
  @ApiIdempotencyHeader()
  createClarification(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: runs.clarificationCreate }) body: z.infer<typeof runs.clarificationCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.clarifications.create(actor, tenantId, projectId, caseId, body, key);
  }

  @Post('test-cases/:caseId/clarifications/:issueId/resolve')
  @ApiEndpoint({
    operationId: 'resolveTestCaseClarification',
    status: 200,
    response: z.strictObject({
      clarification: runs.clarificationResponse,
      caseClarityRevision: z.number().int().nonnegative(),
    }),
  })
  @ApiIdempotencyHeader()
  resolveClarification(
    @CurrentActor() actor: Actor,
    @Param({ schema: issueParams })
    { tenantId, projectId, caseId, issueId }: z.infer<typeof issueParams>,
    @Body({ schema: runs.clarificationResolve }) body: z.infer<typeof runs.clarificationResolve>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.clarifications.resolve(actor, tenantId, projectId, caseId, issueId, body, key);
  }
}
