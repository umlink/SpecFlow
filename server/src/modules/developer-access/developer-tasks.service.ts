import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { WorkItemCommandsService } from '../work-items/work-item-commands.service.js';
import type { LockedTaskState } from '../work-items/work-item-commands.service.js';
import { taskStateResult } from '../tasks/dto/tasks.dto.js';
import { CommentsService } from '../comments/comments.service.js';
import { developerTaskCommit } from './developer-task.dto.js';
import type { UpdateMyTaskInput, CompleteMyTaskInput } from './developer-task.dto.js';
import { completionRecord } from './completion-record.js';
import { TaskTechnicalPlansService } from '../tasks/task-technical-plans.service.js';

const sourceRows = z.array(
  z.object({
    id: z.string(),
    contentRevision: z.union([z.number(), z.bigint()]).transform(Number),
  }),
);
@Injectable()
export class DeveloperTasksService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly commands: WorkItemCommandsService,
    private readonly comments: CommentsService,
    private readonly plans: TaskTechnicalPlansService,
  ) {}

  private async versions(
    tx: Prisma.TransactionClient,
    tenantId: string,
    locked: LockedTaskState,
    input: UpdateMyTaskInput | CompleteMyTaskInput,
  ) {
    if (locked.row.version !== input.expectedVersion)
      throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
    if (locked.requirement) {
      if (input.requirementVersion === null)
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          'Read the associated requirement version first.',
        );
      if (locked.requirement.version !== input.requirementVersion)
        throw new BusinessError(
          409,
          commonErrorCodes.VERSION_CONFLICT,
          'Requirement changed. Read and confirm the current context again.',
        );
    } else if (input.requirementVersion !== null || input.sources.length)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Standalone tasks cannot declare a requirement or PRD sources.',
      );
    if (!input.sources.length) return;
    // The parent requirement is already held FOR SHARE. Source mutations take its exclusive lock.
    const rows = sourceRows.parse(
      await tx.$queryRaw`
      SELECT r.id,r.content_revision AS contentRevision FROM requirement_resources r
      INNER JOIN attachments a ON a.id=r.attachment_id AND a.tenant_id=r.tenant_id AND a.project_id=r.project_id
      WHERE r.tenant_id=${tenantId} AND r.project_id=${input.projectId} AND r.requirement_id=${locked.row.requirementId}
      AND r.category='prd' AND r.node_type='file' AND a.status='active' AND a.upload_completed_at IS NOT NULL
      AND r.id IN (${Prisma.join(input.sources.map((source) => source.resourceId))}) ORDER BY r.id FOR SHARE`,
    );
    const revisions = new Map(rows.map((row) => [row.id, row.contentRevision]));
    if (input.sources.some((source) => revisions.get(source.resourceId) !== source.contentRevision))
      throw new BusinessError(
        409,
        'SOURCE_CHANGED',
        'A selected PRD was changed, deleted or is outside this requirement. Read and confirm again.',
      );
  }
  update(actor: Actor, input: UpdateMyTaskInput, requirePlan = false) {
    return this.write(actor, input, null, requirePlan);
  }
  complete(actor: Actor, input: CompleteMyTaskInput) {
    return this.write(actor, input, completionRecord(input));
  }

  private write(
    actor: Actor,
    input: UpdateMyTaskInput | CompleteMyTaskInput,
    record: string | null,
    requirePlan = false,
  ) {
    const tenantId = actor.tenantId,
      tokenId = actor.personalTokenId;
    if (!tenantId || !tokenId) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const isCompletion = 'summary' in input;
    const operation = isCompletion ? 'complete_my_task' : 'update_my_task_state';
    return dbTransaction(
      this.db,
      async (tx) => {
        // Shared credential/scope protection is retained until this business transaction commits.
        const scope = await this.access.project(actor, tenantId, input.projectId, {
          tx,
          write: true,
        });
        const locked = await this.commands.lockTaskState(
          tx,
          tenantId,
          input.projectId,
          input.taskId,
        );
        if (locked.row.assigneeId !== actor.userId)
          throw new BusinessError(
            403,
            commonErrorCodes.FORBIDDEN,
            'Only the current task assignee can write through this connection.',
          );
        let replayed = true;
        const committed = await idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: isCompletion ? 'developer.task.complete' : 'developer.task.state',
            key: input.idempotencyKey,
            method: 'POST',
            // Historical hash identity is retained for safe REST retries.
            path: `/mcp/projects/${input.projectId}/tasks/${input.taskId}/${operation}`,
            body: { connectionTokenId: tokenId, input },
            upgradeReplay: (result) =>
              Promise.resolve(
                z
                  .object({ task: taskStateResult.strip(), commentId: z.uuid().nullable() })
                  .parse(result),
              ),
          },
          developerTaskCommit,
          async () => {
            replayed = false;
            await this.versions(tx, tenantId, locked, input);
            // Only a fresh write must still meet the delivery conditions. A successful
            // retry can legitimately find the task done or subsequently reopened.
            if (
              locked.requirement?.status === 'cancelled' &&
              (isCompletion || input.to === 'in_progress')
            )
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Requirement cancelled.',
              );
            if (isCompletion) {
              if (locked.row.status !== 'in_progress')
                throw new BusinessError(
                  409,
                  commonErrorCodes.STATE_CONFLICT,
                  'Only an in-progress task can be completed.',
                );
              if (!input.checks.length || input.checks.some((check) => check.status !== 'passed'))
                throw new BusinessError(
                  400,
                  commonErrorCodes.FIELD_VALIDATION,
                  'Provide at least one acceptance check. All submitted checks must pass.',
                );
            }
            if (isCompletion || (requirePlan && input.to === 'in_progress'))
              await this.plans.assertReady(tx, tenantId, input.projectId, input.taskId);
            const task = await this.commands.taskStateInTransaction(
              tx,
              actor,
              tenantId,
              input.projectId,
              input.taskId,
              locked,
              'transition',
              {
                version: input.expectedVersion,
                to: isCompletion ? 'done' : input.to,
                ...('blockedReason' in input && input.blockedReason
                  ? { blockedReason: input.blockedReason }
                  : {}),
              },
              scope,
            );
            let commentId: string | null = null;
            if (record !== null) {
              const comment = await this.comments.createInTransaction(
                tx,
                actor,
                tenantId,
                input.projectId,
                {
                  documentType: 'task',
                  documentId: input.taskId,
                  bodyMd: record,
                  mentions: [],
                  attachments: { mountIds: [] },
                },
                scope,
              );
              commentId = comment.id;
            }
            return { task, commentId };
          },
        );
        const task = replayed ? this.commands.taskStateResult(locked.row) : committed.task;
        return {
          task,
          appliedVersion: committed.task.version,
          commentId: committed.commentId,
          replayed,
        };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
}
