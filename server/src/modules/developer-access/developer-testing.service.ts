import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import type { Actor } from '../identity/actor.js';
import { TestingCasesService } from '../testing/testing-cases.service.js';
import { TestingRunsService } from '../testing/testing-runs.service.js';
import { TestingClarificationsService } from '../testing/testing-clarifications.service.js';
import type * as runs from '../testing/dto/testing-runs.dto.js';
import type {
  CreateMyTestRunInput,
  ClaimMyTestRunInput,
  ReportMyTestResultInput,
  FinishMyTestRunInput,
  CancelMyTestRunInput,
  MarkMyTestCaseUnclearInput,
} from './developer-testing.dto.js';

/** MCP surface over the same Testing services the web uses. The PAT flag
 * allowTestExecution is enforced inside TestingRunsService/Clarifications for
 * every AI-channel write; reads reuse the ordinary authorized read scope. */
type ListTestCasesInput = {
  projectId: string;
  requirementId?: string;
  state?: 'active' | 'retired';
  limit?: number;
  cursor?: string;
};

@Injectable()
export class DeveloperTestingService {
  constructor(
    private readonly cases: TestingCasesService,
    private readonly runs: TestingRunsService,
    private readonly clarifications: TestingClarificationsService,
  ) {}

  private static scope(actor: Actor): { tenantId: string } {
    if (!actor.tenantId || !actor.personalTokenId) {
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    }
    return { tenantId: actor.tenantId };
  }

  listTestCases(actor: Actor, input: ListTestCasesInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.cases.list(actor, tenantId, input.projectId, {
      limit: input.limit ?? 50,
      cursor: input.cursor,
      requirementId: input.requirementId,
      state: input.state,
    });
  }

  getTestCase(actor: Actor, input: { projectId: string; caseId: string }) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.cases.get(actor, tenantId, input.projectId, input.caseId);
  }

  getTestRun(actor: Actor, input: { projectId: string; runId: string }) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.runs.get(actor, tenantId, input.projectId, input.runId);
  }

  createMyTestRun(actor: Actor, input: CreateMyTestRunInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    if (!actor.personalTokenId) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const body: z.infer<typeof runs.runCreate> = {
      requirementId: input.requirementId,
      basisId: input.basisId,
      channel: 'ai',
      caseIds: input.caseIds,
      caseVersions: input.caseVersions,
      context: input.context,
    };
    return this.runs.create(actor, tenantId, input.projectId, body, input.idempotencyKey);
  }

  claimMyTestRun(actor: Actor, input: ClaimMyTestRunInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.runs.claim(
      actor,
      tenantId,
      input.projectId,
      input.runId,
      {
        version: input.version,
        claimId: input.claimId,
      },
      input.idempotencyKey,
    );
  }

  heartbeatMyTestRun(actor: Actor, input: { projectId: string; runId: string; claimId: string }) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.runs.heartbeat(actor, tenantId, input.projectId, input.runId, input.claimId);
  }

  reportMyTestResult(actor: Actor, input: ReportMyTestResultInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    const { projectId, runId, itemId, claimId, idempotencyKey, ...result } = input;
    return this.runs.reportResult(
      actor,
      tenantId,
      projectId,
      runId,
      itemId,
      result,
      idempotencyKey,
      claimId,
    );
  }

  finishMyTestRun(actor: Actor, input: FinishMyTestRunInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.runs.finishAi(
      actor,
      tenantId,
      input.projectId,
      input.runId,
      { version: input.version, remaining: input.remaining },
      input.claimId,
      input.idempotencyKey,
    );
  }

  cancelMyTestRun(actor: Actor, input: CancelMyTestRunInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.runs.cancel(
      actor,
      tenantId,
      input.projectId,
      input.runId,
      {
        version: input.version,
      },
      input.idempotencyKey,
    );
  }

  markMyTestCaseUnclear(actor: Actor, input: MarkMyTestCaseUnclearInput) {
    const { tenantId } = DeveloperTestingService.scope(actor);
    return this.clarifications.create(
      actor,
      tenantId,
      input.projectId,
      input.caseId,
      {
        caseVersion: input.caseVersion,
        stepId: input.stepId ?? undefined,
        issueType: input.issueType,
        questionMd: input.questionMd,
        observationMd: input.observationMd ?? undefined,
        expectedMd: input.expectedMd ?? undefined,
        runId: input.runId,
        runItemId: input.runItemId,
        claimId: input.claimId,
      },
      input.idempotencyKey,
    );
  }
}
