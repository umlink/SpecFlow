import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';

const caseIdParams = projectScopeParams.extend({ caseId: z.uuid() });
const generationRequestParams = projectItemParams.extend({ requestId: z.uuid() });
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { TestingCasesService } from './testing-cases.service.js';
import { TestingGenerationService } from './testing-generation.service.js';
import { TestingAiContextService } from './testing-ai-context.service.js';
import * as dto from './dto/testing.dto.js';
import * as gen from './dto/testing-generation.dto.js';

@ApiBearerAuth()
@ApiTags('testing')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TestingController {
  constructor(
    private readonly cases: TestingCasesService,
    private readonly generation: TestingGenerationService,
    private readonly context: TestingAiContextService,
  ) {}

  // --- requirement-scoped: cases ---

  @Get('requirements/:id/test-cases')
  @ApiEndpoint({ operationId: 'listRequirementTestCases', status: 200, response: dto.testCaseList })
  listRequirementTestCases(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.testCaseQuery }) query: z.infer<typeof dto.testCaseQuery>,
  ) {
    return this.cases.list(actor, tenantId, projectId, { ...query, requirementId: id });
  }

  @Post('requirements/:id/test-cases')
  @ApiEndpoint({ operationId: 'createTestCase', status: 200, response: dto.testCaseResponse })
  @ApiIdempotencyHeader()
  createTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.testCaseCreate }) body: z.infer<typeof dto.testCaseCreate>,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.cases.create(actor, tenantId, projectId, id, body, key);
  }

  @Get('requirements/:id/test-case-ai-context')
  @ApiEndpoint({
    operationId: 'getTestCaseAiContext',
    status: 200,
    response: gen.aiContextResponse,
  })
  getAiContext(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.context.overview(actor, { tenantId, projectId, requirementId: id });
  }

  @Post('requirements/:id/content-change-reads')
  @ApiEndpoint({
    operationId: 'markRequirementContentChangeRead',
    status: 200,
    response: gen.contentChangeReadResponse,
  })
  @ApiIdempotencyHeader()
  markContentChangeRead(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: gen.contentChangeRead }) body: z.infer<typeof gen.contentChangeRead>,
  ) {
    return this.context.markRead(actor, { tenantId, projectId, requirementId: id }, body.revision);
  }

  // --- requirement-scoped: AI generation ---

  @Post('requirements/:id/test-case-generations')
  @ApiEndpoint({
    operationId: 'startTestCaseGeneration',
    status: 200,
    response: gen.generationStartResponse,
  })
  @ApiIdempotencyHeader()
  startGeneration(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: gen.generationStart }) body: z.infer<typeof gen.generationStart>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.generation.generate(actor, tenantId, projectId, id, body, key);
  }

  @Post('requirements/:id/test-case-impact-analyses')
  @ApiEndpoint({
    operationId: 'startTestCaseImpactAnalysis',
    status: 200,
    response: gen.impactAnalysisResponse,
  })
  @ApiIdempotencyHeader()
  startImpactAnalysis(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.generation.impactAnalysis(actor, tenantId, projectId, id, key);
  }

  @Get('requirements/:id/test-case-ai-requests/:requestId')
  @ApiEndpoint({
    operationId: 'getTestCaseGeneration',
    status: 200,
    response: gen.generationRequestResponse,
  })
  getGeneration(
    @CurrentActor() actor: Actor,
    @Param({ schema: generationRequestParams })
    { tenantId, projectId, id, requestId }: z.infer<typeof generationRequestParams>,
  ) {
    return this.generation.request(actor, tenantId, projectId, id, requestId);
  }

  @Post('requirements/:id/test-case-generations/:requestId/confirm')
  @ApiEndpoint({
    operationId: 'confirmTestCaseGeneration',
    status: 200,
    response: gen.generationConfirmResponse,
  })
  @ApiIdempotencyHeader()
  confirmGeneration(
    @CurrentActor() actor: Actor,
    @Param({ schema: generationRequestParams })
    { tenantId, projectId, id, requestId }: z.infer<typeof generationRequestParams>,
    @Body({ schema: gen.generationConfirm }) body: z.infer<typeof gen.generationConfirm>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.generation.confirm(actor, tenantId, projectId, id, requestId, body, key);
  }
}

@ApiBearerAuth()
@ApiTags('testing')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/test-cases')
export class TestCasesController {
  constructor(private readonly cases: TestingCasesService) {}

  @Get('')
  @ApiEndpoint({ operationId: 'listTestCases', status: 200, response: dto.testCaseList })
  listTestCases(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: dto.testCaseQuery }) query: z.infer<typeof dto.testCaseQuery>,
  ) {
    return this.cases.list(actor, tenantId, projectId, query);
  }

  @Get(':caseId')
  @ApiEndpoint({ operationId: 'getTestCase', status: 200, response: dto.testCaseResponse })
  getTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
  ) {
    return this.cases.get(actor, tenantId, projectId, caseId);
  }

  @Patch(':caseId')
  @ApiEndpoint({ operationId: 'updateTestCase', status: 200, response: dto.testCaseResponse })
  @ApiIdempotencyHeader()
  updateTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: dto.testCasePatch }) body: z.infer<typeof dto.testCasePatch>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.cases.patch(actor, tenantId, projectId, caseId, body, key);
  }

  @Post(':caseId/execution-status')
  @ApiEndpoint({
    operationId: 'setTestCaseExecutionStatus',
    status: 200,
    response: dto.testCaseResponse,
  })
  @ApiIdempotencyHeader()
  setExecutionStatus(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams }) { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: dto.testCaseExecution }) body: z.infer<typeof dto.testCaseExecution>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.cases.setExecutionStatus(actor, tenantId, projectId, caseId, body, key);
  }

  @Delete(':caseId')
  @ApiEndpoint({ operationId: 'deleteTestCase', status: 200, response: dto.testCaseDeleted })
  @ApiIdempotencyHeader()
  deleteTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams }) { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: dto.testCaseAction }) body: z.infer<typeof dto.testCaseAction>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.cases.remove(actor, tenantId, projectId, caseId, body, key);
  }

  @Post(':caseId/retire')
  @ApiEndpoint({ operationId: 'retireTestCase', status: 200, response: dto.testCaseResponse })
  @ApiIdempotencyHeader()
  retireTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: dto.testCaseAction }) body: z.infer<typeof dto.testCaseAction>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.cases.retireOrRestore(actor, tenantId, projectId, caseId, 'retire', body, key);
  }

  @Post(':caseId/restore')
  @ApiEndpoint({ operationId: 'restoreTestCase', status: 200, response: dto.testCaseResponse })
  @ApiIdempotencyHeader()
  restoreTestCase(
    @CurrentActor() actor: Actor,
    @Param({ schema: caseIdParams })
    { tenantId, projectId, caseId }: z.infer<typeof caseIdParams>,
    @Body({ schema: dto.testCaseAction }) body: z.infer<typeof dto.testCaseAction>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.cases.retireOrRestore(actor, tenantId, projectId, caseId, 'restore', body, key);
  }
}
