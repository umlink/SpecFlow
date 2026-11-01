import { Injectable } from '@nestjs/common';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { DefectsService } from '../defects/defects.service.js';
import type { Actor } from '../identity/actor.js';
import type {
  ListDefectsInput,
  ReportMyDefectFixInput,
  UpdateMyDefectWorkInput,
} from './developer-defects.dto.js';

@Injectable()
export class DeveloperDefectsService {
  constructor(private readonly defects: DefectsService) {}

  private tenant(actor: Actor): string {
    if (!actor.tenantId || !actor.personalTokenId)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return actor.tenantId;
  }

  list(actor: Actor, input: ListDefectsInput) {
    return this.defects.list(actor, this.tenant(actor), input.projectId, input);
  }

  get(actor: Actor, input: { projectId: string; defectId: string }) {
    return this.defects.get(actor, this.tenant(actor), input.projectId, input.defectId);
  }

  async update(actor: Actor, input: UpdateMyDefectWorkInput) {
    const tenantId = this.tenant(actor);
    const current = await this.defects.get(actor, tenantId, input.projectId, input.defectId);
    if (current.reporter.id !== actor.userId && current.assignee?.id !== actor.userId)
      throw new BusinessError(
        403,
        commonErrorCodes.FORBIDDEN,
        'Only your reported or assigned defects can be updated.',
      );
    return this.defects.transition(
      actor,
      tenantId,
      input.projectId,
      input.defectId,
      {
        version: input.version,
        to: input.to,
        ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
        ...(input.reasonMd !== undefined ? { reasonMd: input.reasonMd } : {}),
      },
      input.idempotencyKey,
    );
  }

  async reportFix(actor: Actor, input: ReportMyDefectFixInput) {
    const tenantId = this.tenant(actor);
    const current = await this.defects.get(actor, tenantId, input.projectId, input.defectId);
    if (current.reporter.id !== actor.userId && current.assignee?.id !== actor.userId)
      throw new BusinessError(
        403,
        commonErrorCodes.FORBIDDEN,
        'Only your reported or assigned defects can report a fix.',
      );
    return this.defects.reportFix(
      actor,
      tenantId,
      input.projectId,
      input.defectId,
      {
        version: input.version,
        result: input.result,
        ...(input.summaryMd !== undefined ? { summaryMd: input.summaryMd } : {}),
        ...(input.commitSha !== undefined ? { commitSha: input.commitSha } : {}),
        ...(input.branch !== undefined ? { branch: input.branch } : {}),
        ...(input.pullRequestUrl !== undefined ? { pullRequestUrl: input.pullRequestUrl } : {}),
        ...(input.ciRunUrl !== undefined ? { ciRunUrl: input.ciRunUrl } : {}),
        ...(input.clientName !== undefined ? { clientName: input.clientName } : {}),
        ...(input.checks !== undefined ? { checks: input.checks } : {}),
      },
      input.idempotencyKey,
    );
  }
}
