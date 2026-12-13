import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { TasksService } from '../tasks/tasks.service.js';
import { openIteration } from '../work-items/work-item-policy.js';
import { maxRelatedTasks, planningCommit } from './developer-planning.dto.js';
import type { CreateRequirementTasksInput } from './developer-planning.dto.js';

const requirementRow = z.array(
  z.object({
    version: z.union([z.number(), z.bigint()]).transform(Number),
    treeVersion: z.union([z.number(), z.bigint()]).transform(Number),
    status: z.string(),
    iterationId: z.string().nullable(),
  }),
);
const sourceRows = z.array(
  z.object({
    id: z.string(),
    contentRevision: z.union([z.number(), z.bigint()]).transform(Number),
  }),
);
const taskRows = z.array(
  z.object({
    id: z.string(),
    version: z.union([z.number(), z.bigint()]).transform(Number),
    title: z.string(),
    status: z.string(),
  }),
);
const titleKey = (title: string) => title.normalize('NFKC').trim().toLocaleLowerCase();

@Injectable()
export class DeveloperPlanningService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly tasks: TasksService,
  ) {}

  createTasks(actor: Actor, input: CreateRequirementTasksInput) {
    const tenantId = actor.tenantId,
      tokenId = actor.personalTokenId;
    if (!tenantId || !tokenId) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return dbTransaction(this.db, async (tx) => {
      // Existing task creation takes shared project protection. This short exclusive
      // lock keeps collection comparison and batch creation atomic against all writers.
      const scope = await this.access.project(actor, tenantId, input.projectId, {
        tx,
        write: true,
        exclusiveProject: true,
      });
      let replayed = true;
      const result = await idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'developer.tasks.create',
          key: input.idempotencyKey,
          method: 'POST',
          // Historical hash identity is retained for safe REST retries.
          path: `/mcp/projects/${input.projectId}/requirements/${input.requirementId}/tasks`,
          body: { connectionTokenId: tokenId, input },
          validateReplay: async (committed) => {
            const ids = z.array(z.object({ id: z.string() }));
            const requirement = ids.parse(
              await tx.$queryRaw`
              SELECT id FROM requirements WHERE tenant_id=${tenantId} AND project_id=${input.projectId}
              AND id=${input.requirementId} FOR SHARE`,
            );
            const tasks = ids.parse(
              await tx.$queryRaw`
              SELECT id FROM tasks WHERE tenant_id=${tenantId} AND project_id=${input.projectId}
              AND id IN (${Prisma.join(committed.createdTasks.map((task) => task.id))}) ORDER BY id FOR SHARE`,
            );
            if (!requirement.length || tasks.length !== committed.createdTasks.length)
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        planningCommit,
        async () => {
          replayed = false;
          const hint = await tx.requirements.findFirst({
            where: { tenantId, projectId: input.projectId, id: input.requirementId },
            select: { iterationId: true },
          });
          if (!hint) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          // Preserve the existing project -> iteration -> requirement lock order.
          await openIteration(tx, tenantId, input.projectId, hint.iterationId);
          const [source] = requirementRow.parse(
            await tx.$queryRaw`
          SELECT version,resource_version AS treeVersion,status,iteration_id AS iterationId FROM requirements
          WHERE tenant_id=${tenantId} AND project_id=${input.projectId} AND id=${input.requirementId} FOR SHARE`,
          );
          if (!source) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (
            source.version !== input.sourceVersion ||
            source.iterationId !== hint.iterationId ||
            (input.treeVersion !== undefined && input.treeVersion !== source.treeVersion)
          )
            throw new BusinessError(
              409,
              'SOURCE_CHANGED',
              'Requirement or resource tree changed. Read and confirm again.',
            );
          if (source.status === 'cancelled')
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          if (source.status === 'done' && !input.confirmCompletedRequirement)
            throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
          // Authorization may establish an earlier RR snapshot before waiting for
          // the project lock. A locking current read must observe the preceding import.
          const existing = taskRows.parse(
            await tx.$queryRaw`
            SELECT id,version,title,status FROM tasks WHERE tenant_id=${tenantId}
            AND project_id=${input.projectId} AND requirement_id=${input.requirementId}
            ORDER BY id LIMIT ${maxRelatedTasks + 1} FOR SHARE`,
          );
          if (existing.length + input.tasks.length > maxRelatedTasks)
            throw new BusinessError(
              413,
              'TOO_LARGE',
              `Import would exceed ${maxRelatedTasks} related tasks. Use the web workflow.`,
            );
          const expected = new Map(input.expectedTasks.map((task) => [task.id, task.version]));
          if (
            existing.length !== expected.size ||
            existing.some((task) => expected.get(task.id) !== task.version)
          )
            throw new BusinessError(
              409,
              'SOURCE_CHANGED',
              'Related tasks changed or were not fully read. Read and confirm again.',
            );
          if (input.sources.length) {
            const sources = sourceRows.parse(
              await tx.$queryRaw`
            SELECT r.id,r.content_revision AS contentRevision FROM requirement_resources r
            INNER JOIN attachments a ON a.id=r.attachment_id AND a.tenant_id=r.tenant_id AND a.project_id=r.project_id
            WHERE r.tenant_id=${tenantId} AND r.project_id=${input.projectId} AND r.requirement_id=${input.requirementId}
            AND r.category='prd' AND r.node_type='file' AND a.status='active' AND a.upload_completed_at IS NOT NULL
            AND r.id IN (${Prisma.join(input.sources.map((item) => item.resourceId))}) ORDER BY r.id FOR SHARE`,
            );
            const revisions = new Map(sources.map((item) => [item.id, item.contentRevision]));
            if (
              input.sources.some((item) => revisions.get(item.resourceId) !== item.contentRevision)
            )
              throw new BusinessError(
                409,
                'SOURCE_CHANGED',
                'A selected PRD changed or is unavailable. Read and confirm again.',
              );
          }
          const titles = new Set(
            existing
              .filter((task) => task.status !== 'cancelled')
              .map((task) => titleKey(task.title)),
          );
          for (const task of input.tasks) {
            const title = titleKey(task.title);
            if (titles.has(title))
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Task title duplicates existing or selected work.',
              );
            titles.add(title);
          }
          const createdTasks = await this.tasks.createRequirementTasksInTransaction(
            tx,
            actor,
            scope,
            { id: input.requirementId, status: source.status, iterationId: source.iterationId },
            input.tasks.map((task) => ({
              title: task.title,
              descriptionMd: task.descriptionMd,
              priority: task.priority,
              estimateHours: task.estimateHours,
              assigneeId: task.assignment === 'me' ? actor.userId : null,
            })),
            input.confirmCompletedRequirement,
          );
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'developer.tasks.create',
            objectType: 'requirement',
            objectId: input.requirementId,
            metadata: {
              connectionTokenId: tokenId,
              taskIds: createdTasks.map((task) => task.id),
              sources: input.sources,
            },
          });
          return { createdTasks };
        },
      );
      return { ...result, replayed };
    });
  }
}
