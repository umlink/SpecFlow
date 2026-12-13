import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { readConfirmedClarifications } from '../requirements/dto/requirements.dto.js';
import * as dto from './dto/task-technical-plans.dto.js';

type RequirementSource = {
  id: string;
  title: string;
  descriptionMd: string | null;
  acceptanceCriteriaMd: string | null;
  prdVersion: number;
  clarifications?: Prisma.JsonValue;
};
type TaskSource = {
  title: string;
  descriptionMd: string | null;
  requirementIdRelation: RequirementSource | null;
};
/** Deliberately excludes versions, status, assignment and scheduling metadata. */
export function technicalPlanSourceHash(task: TaskSource): string {
  const r = task.requirementIdRelation;
  const confirmedClarifications = readConfirmedClarifications(r?.clarifications);
  return createHash('sha256')
    .update(
      JSON.stringify([
        task.title,
        task.descriptionMd ?? '',
        r
          ? [r.id, r.title, r.descriptionMd ?? '', r.acceptanceCriteriaMd ?? '', r.prdVersion]
          : null,
        ...(confirmedClarifications.length ? [confirmedClarifications] : []),
      ]),
    )
    .digest('hex');
}
const requirementSourceSelect = {
  status: true,
  id: true,
  title: true,
  descriptionMd: true,
  acceptanceCriteriaMd: true,
  prdVersion: true,
  clarifications: true,
} satisfies Prisma.RequirementsSelect;

const sourceSelect = {
  id: true,
  title: true,
  descriptionMd: true,
  version: true,
  assigneeId: true,
  status: true,
  requirementIdRelation: {
    select: requirementSourceSelect,
  },
} satisfies Prisma.TasksSelect;
const planSummarySelect = {
  sourceHash: true,
  revision: true,
  updatedAt: true,
  updatedBy: true,
} satisfies Prisma.TaskTechnicalPlansSelect;
type PlanSummary = Prisma.TaskTechnicalPlansGetPayload<{ select: typeof planSummarySelect }>;
function planSummary(plan: PlanSummary | null, hash: string) {
  return dto.technicalPlanSummary.parse({
    status: !plan ? 'missing' : plan.sourceHash === hash ? 'ready' : 'stale',
    revision: plan?.revision ?? 0,
    updatedAt: plan?.updatedAt.toISOString() ?? null,
    updatedBy: plan?.updatedBy ?? null,
  });
}
@Injectable()
export class TaskTechnicalPlansService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  async readInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    taskId: string,
  ) {
    const task = await tx.tasks.findFirst({
      where: { tenantId, projectId, id: taskId },
      select: { ...sourceSelect, technicalPlan: true },
    });
    if (!task) throw new BusinessError(404, 'NOT_FOUND');
    const hash = technicalPlanSourceHash(task);
    return dto.technicalPlanResponse.parse({
      ...planSummary(task.technicalPlan, hash),
      taskId,
      taskVersion: task.version,
      contextHash: hash,
      bodyMd: task.technicalPlan?.bodyMd ?? null,
    });
  }
  get(actor: Actor, tenantId: string, projectId: string, taskId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      return this.readInTransaction(tx, tenantId, projectId, taskId);
    });
  }
  async assertReady(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    taskId: string,
  ) {
    const plan = await this.readInTransaction(tx, tenantId, projectId, taskId);
    if (plan.status !== 'ready')
      throw new BusinessError(
        409,
        'STATE_CONFLICT',
        'Save a current technical execution plan before starting or completing this task.',
      );
  }
  save(
    actor: Actor,
    tenantId: string,
    projectId: string,
    taskId: string,
    input: z.infer<typeof dto.saveTechnicalPlan>,
    key: string,
    ownOnly = false,
  ) {
    const body = input;
    if (!body.bodyMd.trim() || /aiflow-attachment:/i.test(body.bodyMd))
      throw new BusinessError(
        400,
        'FIELD_VALIDATION',
        'Plan requires text and does not support attachment references.',
      );
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        // Same lock order as task state commands: requirement first, then task.
        const hint = await tx.tasks.findFirst({
          where: { tenantId, projectId, id: taskId },
          select: { requirementId: true },
        });
        if (!hint) throw new BusinessError(404, 'NOT_FOUND');
        if (hint.requirementId)
          await tx.$queryRaw`SELECT id FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${hint.requirementId} FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${taskId} FOR UPDATE`;
        const task = await tx.tasks.findFirst({
          where: { tenantId, projectId, id: taskId },
          select: { ...sourceSelect, requirementId: true },
        });
        if (!task) throw new BusinessError(404, 'NOT_FOUND');
        if (task.requirementId !== hint.requirementId)
          throw new BusinessError(409, 'VERSION_CONFLICT');
        if (ownOnly && task.assigneeId !== actor.userId)
          throw new BusinessError(
            403,
            'FORBIDDEN',
            'Only the current assignee can save through this connection.',
          );
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: ownOnly ? 'developer.task.technical-plan' : 'task.technical-plan',
            key,
            method: 'POST',
            path: `/projects/${projectId}/tasks/${taskId}/technical-plan`,
            body: { input: body, connectionTokenId: ownOnly ? actor.personalTokenId : null },
          },
          dto.technicalPlanResponse,
          async () => {
            if (task.version !== body.version) throw new BusinessError(409, 'VERSION_CONFLICT');
            if (
              ['done', 'cancelled'].includes(task.status) ||
              (ownOnly && task.requirementIdRelation?.status === 'cancelled')
            )
              throw new BusinessError(409, 'STATE_CONFLICT');
            const hash = technicalPlanSourceHash(task);
            if (body.contextHash !== hash)
              throw new BusinessError(
                409,
                'SOURCE_CHANGED',
                'Task or requirement content changed. Read the current context and revise the plan.',
              );
            const data = {
              bodyMd: body.bodyMd,
              sourceHash: hash,
              updatedBy: actor.userId,
            };
            const plan = await tx.taskTechnicalPlans.upsert({
              where: { taskId },
              create: { tenantId, projectId, taskId, ...data },
              update: { ...data, revision: { increment: 1 } },
            });
            const updated = await tx.tasks.update({
              where: { id: taskId, version: body.version },
              data: { version: { increment: 1 } },
              select: { version: true },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'task.technical_plan.save',
              objectType: 'task',
              objectId: taskId,
            });
            return dto.technicalPlanResponse.parse({
              ...planSummary(plan, hash),
              taskId,
              taskVersion: updated.version,
              contextHash: hash,
              bodyMd: plan.bodyMd,
            });
          },
        );
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
  list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    query: z.infer<typeof dto.technicalPlansQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const requirement = await tx.requirements.findFirst({
        where: { tenantId, projectId, id: requirementId },
        select: requirementSourceSelect,
      });
      if (!requirement) throw new BusinessError(404, 'NOT_FOUND');
      const binding = {
        tenantId,
        projectId,
        requirementId,
        resource: 'task-technical-plans',
        sort: 'id_asc',
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where = { tenantId, projectId, requirementId };
      const [rows, total, missing] = await Promise.all([
        tx.tasks.findMany({
          where: { ...where, ...(cursor ? { id: { gt: cursor.id } } : {}) },
          select: {
            id: true,
            title: true,
            descriptionMd: true,
            status: true,
            code: true,
            assigneeIdRelation: { select: { id: true, displayName: true } },
            technicalPlan: { select: planSummarySelect },
          },
          orderBy: { id: 'asc' },
          take: query.limit + 1,
        }),
        tx.tasks.count({ where }),
        tx.tasks.count({ where: { ...where, technicalPlan: null } }),
      ]);
      const items = rows.slice(0, query.limit),
        last = items.at(-1),
        hasMore = rows.length > query.limit;
      return dto.requirementPlansResponse.parse({
        items: items.map((task) => ({
          id: task.id,
          code: task.code,
          title: task.title,
          status: task.status,
          assignee: task.assigneeIdRelation,
          plan: planSummary(
            task.technicalPlan,
            technicalPlanSourceHash({ ...task, requirementIdRelation: requirement }),
          ),
        })),
        total,
        missing,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ id: last.id, at: new Date(0) }, binding) : null,
        },
      });
    });
  }
}
