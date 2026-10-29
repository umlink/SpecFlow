import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { businessCodeReplay } from '../work-items/business-code.js';
import { Injectable, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { TasksService } from '../tasks/tasks.service.js';
import { openIteration } from '../work-items/work-item-policy.js';
import { AiService } from './ai.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import { modelMarkdown } from './ai-input.js';
import { breakdownOutput, confirmBreakdownResponse } from './dto/breakdown.dto.js';
import type { breakdownBody, confirmBreakdownBody } from './dto/breakdown.dto.js';

const sourceCounter = z
  .union([z.number().int(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(4294967295));
const sourceSchema = z.object({
  id: z.string(),
  status: z.string(),
  version: sourceCounter,
  iterationId: z.string().nullable(),
});

@Injectable()
export class AiBreakdownService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly ai: AiService,
    private readonly settings: AiSettingsService,
    private readonly tasks: TasksService,
  ) {}

  private async source(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    id: string,
    version: number,
    exclusive = false,
  ) {
    const lock = exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const [row] = z
      .array(sourceSchema)
      .parse(
        await tx.$queryRaw`SELECT id,status,version,iteration_id AS iterationId FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} ${lock}`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (row.status === 'cancelled') throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
    if (row.version !== version) throw new BusinessError(409, 'SOURCE_CHANGED');
    return row;
  }
  async generate(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof breakdownBody>,
    key: string,
  ) {
    const variables = await runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        const requirement = await tx.requirements.findFirst({
          where: { tenantId, projectId, id },
          select: { title: true, descriptionMd: true, priority: true, version: true, status: true },
        });
        if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        if (requirement.status === 'cancelled')
          throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
        if (requirement.version !== body.sourceVersion)
          throw new BusinessError(409, 'SOURCE_CHANGED');
        const project = await tx.projects.findFirstOrThrow({
          where: { tenantId, id: projectId },
          select: { name: true, description: true },
        });
        const linked = await tx.$queryRaw<
          unknown[]
        >`SELECT /*+ MAX_EXECUTION_TIME(2000) */ title,status,CAST(estimate_hours AS CHAR) AS estimateHours FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND requirement_id=${id} ORDER BY id LIMIT 1001`;
        if (linked.length > 1000)
          throw new BusinessError(
            400,
            'AI_INPUT_TOO_LARGE',
            'Too many linked tasks; narrow the requirement before generating.',
          );
        const tasks = z
          .array(
            z.object({
              title: z.string(),
              status: z.string(),
              estimateHours: z.string().nullable(),
            }),
          )
          .parse(linked);
        return {
          requirement: JSON.stringify({
            title: requirement.title,
            descriptionMd: modelMarkdown(requirement.descriptionMd),
            priority: requirement.priority,
          }),
          project: JSON.stringify({
            name: project.name,
            description: modelMarkdown(project.description),
          }),
          linked_tasks: JSON.stringify(tasks),
        };
      }),
    );
    const result = await this.ai.generate(actor, tenantId, {
      feature: 'breakdown',
      projectId,
      key,
      params: { sourceRequirementId: id, sourceVersion: body.sourceVersion },
      sourceRequirementId: id,
      sourceVersion: body.sourceVersion,
      variables,
      outputSchema: breakdownOutput,
      outputInstructions:
        'Return only a JSON object {"drafts":[{"title":"string <=200 characters","descriptionMd":"Markdown string or null","priority":"P0|P1|P2|P3","estimateHours":"positive decimal string <=9999.99 or null"}]}. Initially return 2 to 8 drafts. No assignee, iteration, status, tools, or other fields. These are suggestions requiring manual confirmation.',
      validateSource: async (tx) => {
        await this.source(tx, tenantId, projectId, id, body.sourceVersion);
      },
    });
    if (!result.replayed)
      return {
        requestId: result.requestId,
        sourceVersion: body.sourceVersion,
        status: 'success' as const,
        drafts: result.result.drafts,
      };
    if (result.status === 'processing')
      return {
        requestId: result.requestId,
        sourceVersion: body.sourceVersion,
        status: 'processing' as const,
      };
    const code =
      result.status === 'success'
        ? 'TEMPORARY_RESULT_UNAVAILABLE'
        : (result.errorCode ?? 'AI_REQUEST_INVALIDATED');
    throw new HttpException(
      {
        code,
        aiRequestId: result.requestId,
        detail: 'Use a new operation after reviewing the current requirement.',
      },
      result.status === 'failed' ? (code === 'AI_TIMEOUT' ? 504 : 502) : 409,
    );
  }
  async confirm(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof confirmBreakdownBody>,
    key: string,
  ) {
    return this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const settings = await this.settings.lockSettings(tx, tenantId);
      if (!settings.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
      const hint = await tx.requirements.findFirst({
        where: { tenantId, projectId, id },
        select: { iterationId: true },
      });
      if (!hint) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      await openIteration(tx, tenantId, projectId, hint.iterationId);
      const source = await this.source(tx, tenantId, projectId, id, body.sourceVersion, true);
      if (source.iterationId !== hint.iterationId) throw new BusinessError(409, 'SOURCE_CHANGED');
      if (source.status === 'done' && !body.confirmCompletedRequirement)
        throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
      const request = await tx.aiRequests.findFirst({
        where: {
          id: body.requestId,
          tenantId,
          projectId,
          userId: actor.userId,
          feature: 'breakdown',
          sourceRequirementId: id,
        },
      });
      if (!request) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (request.sourceVersion !== body.sourceVersion)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      const feature = await tx.aiFeatureConfigs.findFirst({
        where: { id: request.featureConfigId ?? '', tenantId, enabled: true },
      });
      const provider = await tx.aiProviders.findFirst({
        where: { id: request.providerId ?? '', tenantId, enabled: true },
      });
      if (!feature || !provider) throw new BusinessError(409, 'AI_NOT_CONFIGURED');
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'ai.breakdown.confirm',
          upgradeReplay: async (value) => {
            const result = z
              .object({ createdTasks: z.array(z.unknown()) })
              .passthrough()
              .parse(value);
            return {
              ...result,
              createdTasks: await Promise.all(
                result.createdTasks.map(businessCodeReplay(tx, tenantId, projectId, 'T')),
              ),
            };
          },
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/requirements/${id}/confirm-breakdown`,
          body: { ...body, confirmCompletedRequirement: body.confirmCompletedRequirement ?? false },
          validateReplay: async (result) => {
            const count = await tx.tasks.count({
              where: {
                tenantId,
                projectId,
                id: { in: result.createdTasks.map((task) => task.id) },
              },
            });
            if (count !== result.createdTasks.length)
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        confirmBreakdownResponse,
        async () => {
          if (request.confirmedAt) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          if (request.status !== 'success') throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          const created = [];
          for (const input of body.tasks) {
            if (input.requirementId !== undefined && input.requirementId !== id)
              throw new BusinessError(400, 'TASK_REQUIREMENT_MISMATCH');
            if (input.iterationId !== undefined && input.iterationId !== source.iterationId)
              throw new BusinessError(400, 'TASK_ITERATION_MISMATCH');
            created.push(
              await this.tasks.createInTransaction(tx, actor, tenantId, projectId, {
                ...input,
                requirementId: id,
                iterationId: source.iterationId,
                confirmCompletedRequirement: body.confirmCompletedRequirement ?? false,
              }),
            );
          }
          const changed = await tx.aiRequests.updateMany({
            where: {
              id: request.id,
              status: 'success',
              confirmedAt: null,
              sourceVersion: body.sourceVersion,
            },
            data: { confirmedAt: new Date() },
          });
          if (changed.count !== 1) throw new BusinessError(409, 'ALREADY_CONFIRMED');
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'ai.breakdown.confirm',
            objectType: 'ai_request',
            objectId: request.id,
            metadata: { createdTaskIds: created.map((task) => task.id) },
          });
          return { requestId: request.id, createdTasks: created };
        },
      );
    });
  }
}
