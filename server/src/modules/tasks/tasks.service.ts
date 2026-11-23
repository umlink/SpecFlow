import {
  projectDocuments,
  mergeDocuments,
  readDocuments,
  resourceMarkdown,
} from '../../common/rich-text/rich-text.js';
import { taskListCount } from './task-list-count.js';
import { replaceLabels } from '../labels/label-links.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { inlineAttachmentIds } from '../attachments/markdown-references.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import {
  businessCodeReplay,
  nextBusinessCode,
  nextBusinessCodes,
} from '../work-items/business-code.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { todayIn, calendarDate } from '../../common/utils/calendar.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { Actor } from '../identity/actor.js';
import {
  qualifiedAssignee,
  qualifiedAssignees,
  openIteration,
  scopeEvent,
} from '../work-items/work-item-policy.js';
import { taskTerminalStatusValues } from '../work-items/work-item-status.js';
import { historyQuery, historyResponse } from '../work-items/work-item.dto.js';
import * as dto from './dto/tasks.dto.js';
const summarySelect = {
  parentTaskId: true,
  labelLinks: { select: { label: { select: { id: true, name: true, color: true } } } },
  requirementId: true,
  estimateHours: true,
  dueDate: true,
  id: true,
  code: true,
  projectId: true,
  title: true,
  priority: true,
  status: true,
  assigneeIdRelation: { select: { id: true, displayName: true, avatarUrl: true } },
  iterationId: true,
  version: true,
  createdByRelation: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TasksSelect;
const detailSelect = {
  documents: true,
  ...summarySelect,
  descriptionMd: true,
  blockedReason: true,
} satisfies Prisma.TasksSelect;
type Summary = Prisma.TasksGetPayload<{ select: typeof summarySelect }>;
type Detail = Prisma.TasksGetPayload<{ select: typeof detailSelect }>;
type TaskPatch = z.infer<typeof dto.taskPatch>;
type TaskRelationState = Pick<Detail, 'id' | 'status' | 'requirementId' | 'iterationId'>;
type RequirementCreationSource = { id: string; status: string; iterationId: string | null };
type PreparedRequirementTask = {
  requirement: RequirementCreationSource;
  assigneeIds: ReadonlySet<string>;
  effectiveDate: Date;
  code: string;
};
async function taskEffectiveDate(tx: Prisma.TransactionClient, tenantId: string): Promise<Date> {
  const settings = await tx.tenantSettings.findUniqueOrThrow({
    where: { tenantId },
    select: { timezone: true },
  });
  return calendarDate(todayIn(settings.timezone));
}
const patchStateSchema = z.object({
  id: z.string(),
  version: z.union([z.number().int().nonnegative(), z.bigint()]).transform(Number),
  status: dto.taskStatus,
  assigneeId: z.string().nullable(),
  requirementId: z.string().nullable(),
  iterationId: z.string().nullable(),
  title: z.string(),
});
function taskPatchData(
  body: TaskPatch,
  documents: Prisma.InputJsonValue | undefined,
  requirementId: string | null,
  iterationId: string | null,
): Prisma.TasksUncheckedUpdateInput {
  return {
    ...(documents === undefined ? {} : { documents }),
    ...(body.title === undefined ? {} : { title: body.title }),
    ...(body.descriptionMd === undefined ? {} : { descriptionMd: body.descriptionMd }),
    ...(body.priority === undefined ? {} : { priority: body.priority }),
    ...(body.assigneeId === undefined ? {} : { assigneeId: body.assigneeId }),
    ...(body.estimateHours === undefined
      ? {}
      : {
          estimateHours:
            body.estimateHours === null ? null : new Prisma.Decimal(body.estimateHours),
        }),
    ...(body.dueDate === undefined
      ? {}
      : { dueDate: body.dueDate ? calendarDate(body.dueDate) : null }),
    ...(body.requirementId !== undefined || body.iterationId !== undefined
      ? { requirementId, iterationId }
      : {}),
    version: { increment: 1 },
  };
}
function summary(row: Summary) {
  return dto.taskSummary.parse({
    parentTaskId: row.parentTaskId,
    labels: row.labelLinks.map((link) => link.label),
    requirementId: row.requirementId,
    estimateHours: row.estimateHours?.toFixed(2) ?? null,
    dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
    id: row.id,
    code: row.code,
    projectId: row.projectId,
    title: row.title,
    priority: row.priority,
    status: row.status,
    assignee: row.assigneeIdRelation,
    iterationId: row.iterationId,
    version: row.version,
    createdBy: row.createdByRelation,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}
function detail(row: Detail) {
  return {
    ...summary(row),
    documents: readDocuments(row.documents),
    descriptionMd: row.descriptionMd,
    blockedReason: row.blockedReason,
  };
}
/** JSON columns return a stable key order, so identical content compares equal here. */
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
@Injectable()
export class TasksService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
  ) {}
  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.taskQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'tasks',
        parentTaskId: query.parentTaskId ?? null,
        labelId: query.labelId ?? null,
        code: query.code ?? null,
        requirementId: query.requirementId ?? null,
        unlinked: query.unlinked ?? false,
        dueFrom: query.dueFrom ?? null,
        dueTo: query.dueTo ?? null,
        sort: 'updatedAt_desc_id_desc',
        status: query.status ?? null,
        priority: query.priority ?? null,
        assigneeId: query.assigneeId ?? null,
        unassigned: query.unassigned ?? false,
        iterationId: query.iterationId ?? null,
        unplanned: query.unplanned ?? false,
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where: Prisma.TasksWhereInput = {
        tenantId,
        projectId,
        ...(query.code ? { code: query.code } : {}),
        ...(query.parentTaskId ? { parentTaskId: query.parentTaskId } : {}),
        ...(query.labelId ? { labelLinks: { some: { labelId: query.labelId } } } : {}),
        ...(query.unlinked
          ? { requirementId: null }
          : query.requirementId
            ? { requirementId: query.requirementId }
            : {}),
        ...(query.dueFrom || query.dueTo
          ? {
              dueDate: {
                ...(query.dueFrom ? { gte: calendarDate(query.dueFrom) } : {}),
                ...(query.dueTo ? { lte: calendarDate(query.dueTo) } : {}),
              },
            }
          : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
        ...(query.unassigned
          ? { assigneeId: null }
          : query.assigneeId
            ? { assigneeId: query.assigneeId }
            : {}),
        ...(query.unplanned
          ? { iterationId: null }
          : query.iterationId
            ? { iterationId: query.iterationId }
            : {}),
      };
      const position = cursor
        ? {
            OR: [{ updatedAt: { lt: cursor.at } }, { updatedAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {};
      const [rows, total] = await Promise.all([
        tx.tasks.findMany({
          where: { AND: [where, position] },
          select: summarySelect,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
        taskListCount(tx, where),
      ]);
      const items = rows.slice(0, query.limit),
        last = items.at(-1),
        hasMore = rows.length > query.limit;
      const requirementIds = [...new Set(items.flatMap((row) => row.requirementId ?? []))];
      const requirements = requirementIds.length
        ? await tx.requirements.findMany({
            where: { tenantId, projectId, id: { in: requirementIds } },
            select: { id: true, code: true, title: true },
          })
        : [];
      const requirementById = new Map(
        requirements.map(({ id, code, title }) => [id, { code, title }]),
      );
      return {
        items: items.map((row) => ({
          ...summary(row),
          requirement: row.requirementId ? (requirementById.get(row.requirementId) ?? null) : null,
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
      };
    });
  }
  async responseInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
  ) {
    await this.access.project(actor, tenantId, projectId, { tx });
    const row = await tx.tasks.findFirst({
      where: { tenantId, projectId, id },
      select: detailSelect,
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return detail(row);
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.tasks.findFirst({
        where: { id, tenantId, projectId },
        select: detailSelect,
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return detail(row);
    });
  }
  async children(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      if (!(await tx.tasks.findFirst({ where: { id, tenantId, projectId }, select: { id: true } })))
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const rows = await tx.tasks.findMany({
        where: { tenantId, projectId, parentTaskId: id },
        select: summarySelect,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 100,
      });
      const time = await tx.timeEntries.groupBy({
        by: ['taskId'],
        where: { tenantId, projectId, taskId: { in: [id, ...rows.map((row) => row.id)] } },
        _sum: { hours: true },
      });
      const hours = new Map(
        time.map((row) => [row.taskId, row._sum.hours ?? new Prisma.Decimal(0)]),
      );
      const sum = (items: typeof rows) =>
        items
          .reduce((total, row) => total.add(hours.get(row.id) ?? 0), new Prisma.Decimal(0))
          .toFixed(2);
      return {
        items: rows.map(summary),
        total: rows.length,
        completed: rows.filter((row) => row.status === 'done').length,
        cancelled: rows.filter((row) => row.status === 'cancelled').length,
        estimateHours: rows
          .filter((row) => row.status !== 'cancelled')
          .reduce((total, row) => total.add(row.estimateHours ?? 0), new Prisma.Decimal(0))
          .toFixed(2),
        actualHours: sum(rows),
        cancelledActualHours: sum(rows.filter((row) => row.status === 'cancelled')),
        parentActualHours: (hours.get(id) ?? new Prisma.Decimal(0)).toFixed(2),
      };
    });
  }
  private async requirement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    id: string,
  ) {
    const [row] = z
      .array(z.object({ id: z.string(), iterationId: z.string().nullable(), status: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT id,iteration_id AS iterationId,status FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR SHARE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: dto.TaskCreate,
    key: string,
  ) {
    projectDocuments(body);
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        exclusiveProject: Boolean(body.parentTaskId),
      });
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'task.create',
          upgradeReplay: businessCodeReplay(tx, tenantId, projectId, 'T'),
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/tasks`,
          body: {
            ...body,
            // Omitted child ownership inherits from the parent; explicit null detaches it.
            // Keep those distinct in the replay hash without changing legacy root requests.
            ...(body.parentTaskId
              ? {
                  inheritRequirement: body.requirementId === undefined,
                  inheritIteration: body.iterationId === undefined,
                }
              : {}),
            descriptionMd: body.descriptionMd ?? null,
            assigneeId: body.assigneeId ?? null,
            requirementId: body.requirementId ?? null,
            iterationId: body.iterationId ?? null,
            estimateHours: body.estimateHours ?? null,
            dueDate: body.dueDate ?? null,
            confirmCompletedRequirement: body.confirmCompletedRequirement ?? false,
          },
          validateReplay: async (result) => {
            if (
              !(await tx.tasks.findFirst({
                where: { tenantId, projectId, id: result.id },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        dto.taskResponse,
        () => this.createAuthorizedInTransaction(tx, actor, tenantId, projectId, body, scope),
      );
    });
  }
  /** Confirmed import: caller holds the project, open iteration and requirement source locks. */
  async createRequirementTasksInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    scope: ProjectContext,
    requirement: RequirementCreationSource,
    drafts: (Pick<dto.TaskCreate, 'title' | 'descriptionMd' | 'priority' | 'estimateHours'> & {
      assigneeId: string | null;
    })[],
    confirmCompletedRequirement: boolean,
  ): Promise<dto.TaskResponse[]> {
    if (!drafts.length) return [];
    const tenantId = scope.tenant.id,
      projectId = scope.project.id;
    const assigneeIds = new Set(
      drafts.flatMap((draft) => (draft.assigneeId ? [draft.assigneeId] : [])),
    );
    await qualifiedAssignees(tx, tenantId, projectId, [...assigneeIds]);
    const effectiveDate = await taskEffectiveDate(tx, tenantId);
    const codes = await nextBusinessCodes(tx, tenantId, projectId, 'T', drafts.length);
    const result: dto.TaskResponse[] = [];
    for (const [index, draft] of drafts.entries()) {
      const code = codes[index];
      if (!code) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      result.push(
        await this.createAuthorizedInTransaction(
          tx,
          actor,
          tenantId,
          projectId,
          {
            ...draft,
            requirementId: requirement.id,
            iterationId: requirement.iterationId,
            confirmCompletedRequirement,
            attachments: { mountIds: [] },
          },
          scope,
          { requirement, assigneeIds, effectiveDate, code },
        ),
      );
    }
    return result;
  }
  private async createAuthorizedInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: dto.TaskCreate,
    scope: ProjectContext,
    prepared?: PreparedRequirementTask,
  ): Promise<dto.TaskResponse> {
    const body = dto.taskCreate.parse(input);
    projectDocuments(body);
    if (body.parentTaskId) {
      const parent = await tx.tasks.findFirst({
        where: { id: body.parentTaskId, tenantId, projectId },
        select: { parentTaskId: true, status: true, requirementId: true, iterationId: true },
      });
      if (!parent) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (parent.parentTaskId)
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          'Only one child level is supported.',
        );
      if (taskTerminalStatusValues.some((status) => status === parent.status))
        throw new BusinessError(
          409,
          commonErrorCodes.STATE_CONFLICT,
          'Reopen the parent before adding children.',
        );
      if (
        (await tx.tasks.count({
          where: { tenantId, projectId, parentTaskId: body.parentTaskId },
        })) >= 100
      )
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Child task limit reached.');
      if (body.requirementId === undefined) body.requirementId = parent.requirementId;
      if (body.iterationId === undefined && body.requirementId === null)
        body.iterationId = parent.iterationId;
    }

    if (body.assigneeId && !prepared?.assigneeIds.has(body.assigneeId))
      await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
    let iterationId = body.iterationId ?? null;
    // Project scope is already held; lock iteration before requirement to preserve global order.
    if (body.requirementId) {
      const source = prepared?.requirement.id === body.requirementId ? prepared.requirement : null;
      let requirement = source;
      if (!requirement) {
        const [hint] = z
          .array(z.object({ iterationId: z.string().nullable() }))
          .parse(
            await tx.$queryRaw`SELECT iteration_id AS iterationId FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${body.requirementId}`,
          );
        if (hint?.iterationId) await openIteration(tx, tenantId, projectId, hint.iterationId);
        requirement = await this.requirement(tx, tenantId, projectId, body.requirementId);
      }
      if (requirement.status === 'cancelled')
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Requirement is cancelled.');
      if (requirement.status === 'done' && !body.confirmCompletedRequirement)
        throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
      if (body.iterationId !== undefined && body.iterationId !== requirement.iterationId)
        throw new BusinessError(
          400,
          requirement.iterationId ? 'TASK_ITERATION_MISMATCH' : 'REQUIREMENT_NOT_PLANNED',
        );
      iterationId = requirement.iterationId;
      if (!source) await openIteration(tx, tenantId, projectId, iterationId);
    } else await openIteration(tx, tenantId, projectId, iterationId);
    const row = await tx.tasks.create({
      data: {
        id: newId(),
        parentTaskId: body.parentTaskId ?? null,
        code: prepared?.code ?? (await nextBusinessCode(tx, tenantId, projectId, 'T')),
        tenantId,
        projectId,
        title: body.title,
        descriptionMd: body.descriptionMd ?? null,
        documents: mergeDocuments(body, ['descriptionMd']),
        priority: body.priority,
        assigneeId: body.assigneeId ?? null,
        requirementId: body.requirementId ?? null,
        iterationId,
        estimateHours:
          body.estimateHours === undefined || body.estimateHours === null
            ? null
            : new Prisma.Decimal(body.estimateHours),
        dueDate: body.dueDate ? calendarDate(body.dueDate) : null,
        createdBy: actor.userId,
      },
      select: detailSelect,
    });
    const effectiveDate = prepared?.effectiveDate ?? (await taskEffectiveDate(tx, tenantId));
    await tx.taskStatusHistory.createMany({
      data: {
        id: newId(),
        tenantId,
        projectId,
        taskId: row.id,
        taskVersion: 0,
        fromStatus: null,
        toStatus: 'todo',
        actorId: actor.userId,
        metadata: { effectiveDate: effectiveDate.toISOString().slice(0, 10) },
      },
    });
    if (iterationId) {
      await scopeEvent(tx, {
        tenantId,
        iterationId,
        objectType: 'task',
        objectId: row.id,
        eventType: 'added',
        actorId: actor.userId,
        effectiveDate,
      });
    }
    const inlineIds = inlineAttachmentIds(row.descriptionMd ?? '');
    // A new document has no previous references to reconcile. Keep Markdown
    // validation, and skip redundant qualification/source queries when empty.
    if (body.attachments.mountIds.length || inlineIds.length)
      await this.attachments.syncReferences(
        tx,
        actor,
        { tenantId, projectId, documentType: 'task', documentId: row.id },
        {
          mountIds: body.attachments.mountIds,
          markdown: resourceMarkdown(readDocuments(row.documents).descriptionMd, row.descriptionMd),
        },
        scope,
      );
    if (body.assigneeId)
      await this.notifications.emit(
        tx,
        {
          eventId: 'task.create.' + row.id,
          tenantId,
          projectId,
          type: 'task_assigned',
          documentType: 'task',
          documentId: row.id,
          title: row.title,
          actorId: actor.userId,
          recipientIds: [body.assigneeId],
        },
        { scope, documentType: 'task', documentId: row.id },
      );
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action: 'task.create',
      objectType: 'task',
      objectId: row.id,
    });
    if (body.labelIds?.length) {
      await replaceLabels(tx, tenantId, projectId, row.id, 'task', body.labelIds);
      return this.responseInTransaction(tx, actor, tenantId, projectId, row.id);
    }
    return detail(row);
  }
  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.taskPatch>,
  ) {
    projectDocuments(body);
    return dbTransaction(this.db, async (tx) => {
      const relations = body.requirementId !== undefined || body.iterationId !== undefined;
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        exclusiveProject: relations,
      });
      const assignee = await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
      // Relationship changes protect a parent invariant from the start; ordinary content edits use shared project locks.
      let targetRequirement: Awaited<ReturnType<TasksService['requirement']>> | null = null;
      if (relations) {
        const hint = await tx.tasks.findFirst({
          where: { tenantId, projectId, id },
          select: { requirementId: true },
        });
        if (!hint) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        const requirementId =
          body.requirementId === undefined ? hint.requirementId : body.requirementId;
        if (body.iterationId) await openIteration(tx, tenantId, projectId, body.iterationId);
        if (requirementId)
          targetRequirement = await this.requirement(tx, tenantId, projectId, requirementId);
      }
      const [locked] = z.array(patchStateSchema).parse(
        await tx.$queryRaw`SELECT id,version,status,assignee_id AS assigneeId,
          requirement_id AS requirementId,iteration_id AS iterationId,
          ${body.assigneeId === undefined ? Prisma.sql`''` : Prisma.sql`title`} AS title
          FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`,
      );
      if (!locked) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const needsContent =
        body.descriptionMd !== undefined ||
        body.documents !== undefined ||
        body.attachments !== undefined;
      const content = needsContent
        ? await tx.tasks.findUniqueOrThrow({
            where: { id, tenantId, projectId },
            select: { documents: true, descriptionMd: true },
          })
        : null;
      const old = {
        ...locked,
        documents: content?.documents ?? null,
        descriptionMd: content?.descriptionMd ?? null,
      };
      if (actor.personalTokenId && old.assigneeId !== actor.userId)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (old.version !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const { requirementId, iterationId } = await this.resolvePatchRelations(
        tx,
        tenantId,
        projectId,
        old,
        body,
        targetRequirement,
      );
      if (body.labelIds !== undefined)
        await replaceLabels(tx, tenantId, projectId, id, 'task', body.labelIds);
      const updatedAt = new Date();
      const version = old.version + 1;
      const changedDocuments =
        body.descriptionMd !== undefined || body.documents !== undefined
          ? mergeDocuments(body, ['descriptionMd'], old.documents)
          : undefined;
      const documents = changedDocuments ?? old.documents;
      const descriptionMd =
        body.descriptionMd === undefined ? old.descriptionMd : body.descriptionMd;
      const changed = await tx.tasks.updateMany({
        where: { id, tenantId, projectId, version: body.version },
        data: { ...taskPatchData(body, changedDocuments, requirementId, iterationId), updatedAt },
      });
      if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      await this.recordIterationChange(tx, actor, tenantId, old, iterationId);
      // Reference sync only consumes the stored document plus an explicit mount list, so an
      // unchanged body would revalidate identical rows and rewrite nothing; skipping is exact.
      const referencesChanged =
        body.attachments !== undefined ||
        (needsContent &&
          (descriptionMd !== old.descriptionMd || !sameJson(documents, old.documents)));
      if (referencesChanged) {
        const mountIds =
          body.attachments?.mountIds ??
          (
            await tx.attachmentReferences.findMany({
              where: {
                tenantId,
                projectId,
                documentType: 'task',
                documentId: id,
                referenceType: 'mount',
              },
              select: { attachmentId: true },
            })
          ).map((ref) => ref.attachmentId);
        await this.attachments.syncReferences(
          tx,
          actor,
          { tenantId, projectId, documentType: 'task', documentId: id },
          {
            mountIds,
            markdown: resourceMarkdown(readDocuments(documents).descriptionMd, descriptionMd),
          },
          scope,
        );
      }
      if (body.assigneeId !== undefined && old.assigneeId !== body.assigneeId)
        await this.notifications.emitTaskAssignment(tx, scope, {
          taskId: id,
          taskVersion: version,
          title: body.title ?? old.title,
          actorId: actor.userId,
          previousAssigneeId: old.assigneeId,
          assigneeId: body.assigneeId,
        });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'task.update',
        objectType: 'task',
        objectId: id,
      });
      const labels = body.labelIds?.length
        ? await tx.projectLabels.findMany({
            where: { tenantId, projectId, id: { in: body.labelIds } },
            select: { id: true, name: true, color: true },
          })
        : [];
      return dto.taskWriteResult.parse({
        id,
        version,
        updatedAt: updatedAt.toISOString(),
        ...(body.title === undefined ? {} : { title: body.title }),
        ...(body.priority === undefined ? {} : { priority: body.priority }),
        ...(body.assigneeId === undefined ? {} : { assignee }),
        ...(body.labelIds === undefined ? {} : { labels }),
        ...(body.requirementId === undefined ? {} : { requirementId }),
        ...(body.iterationId !== undefined || iterationId !== old.iterationId
          ? { iterationId }
          : {}),
        ...(body.estimateHours === undefined
          ? {}
          : {
              estimateHours:
                body.estimateHours === null
                  ? null
                  : new Prisma.Decimal(body.estimateHours).toFixed(2),
            }),
        ...(body.dueDate === undefined ? {} : { dueDate: body.dueDate }),
        ...(body.descriptionMd !== undefined || body.documents !== undefined
          ? { descriptionMd, documents: readDocuments(documents) }
          : {}),
      });
    });
  }
  private async resolvePatchRelations(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    old: TaskRelationState,
    body: TaskPatch,
    targetRequirement: { status: string; iterationId: string | null } | null,
  ) {
    const requirementId = body.requirementId === undefined ? old.requirementId : body.requirementId;
    let iterationId = body.iterationId === undefined ? old.iterationId : body.iterationId;
    const changedRequirement = requirementId !== old.requirementId;
    if (
      taskTerminalStatusValues.some((status) => status === old.status) &&
      (changedRequirement || iterationId !== old.iterationId)
    )
      throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
    if (targetRequirement && changedRequirement) {
      if (targetRequirement.status === 'cancelled')
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      if (targetRequirement.status === 'done' && !body.confirmCompletedRequirement)
        throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
      if (targetRequirement.iterationId !== old.iterationId)
        throw new BusinessError(
          400,
          targetRequirement.iterationId ? 'TASK_ITERATION_MISMATCH' : 'REQUIREMENT_NOT_PLANNED',
        );
      await openIteration(tx, tenantId, projectId, targetRequirement.iterationId);
    }
    if (targetRequirement) {
      if (body.iterationId !== undefined && body.iterationId !== old.iterationId)
        throw new BusinessError(400, 'TASK_ITERATION_MISMATCH');
      iterationId = old.iterationId;
    }
    if (!targetRequirement && iterationId !== old.iterationId)
      await openIteration(tx, tenantId, projectId, iterationId);
    return { requirementId, iterationId };
  }
  private async recordIterationChange(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    old: TaskRelationState,
    iterationId: string | null,
  ): Promise<void> {
    if (iterationId === old.iterationId) return;
    const settings = await tx.tenantSettings.findUniqueOrThrow({
        where: { tenantId },
        select: { timezone: true },
      }),
      effectiveDate = calendarDate(todayIn(settings.timezone));
    if (old.iterationId)
      await scopeEvent(tx, {
        tenantId,
        iterationId: old.iterationId,
        objectType: 'task',
        objectId: old.id,
        eventType: 'removed',
        actorId: actor.userId,
        effectiveDate,
      });
    if (iterationId)
      await scopeEvent(tx, {
        tenantId,
        iterationId,
        objectType: 'task',
        objectId: old.id,
        eventType: 'added',
        actorId: actor.userId,
        effectiveDate,
      });
  }
  async history(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    query: z.infer<typeof historyQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      if (
        !(await tx.tasks.findFirst({
          where: { tenantId, projectId, id },
          select: { id: true },
        }))
      )
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const binding = {
          tenantId,
          projectId,
          id,
          resource: 'task-history',
          sort: 'createdAt_desc_id_desc',
        },
        cursor = decodeCursor(query.cursor, binding),
        where = { tenantId, taskId: id };
      const position = cursor
        ? {
            OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {};
      const [rows, total] = await Promise.all([
        tx.taskStatusHistory.findMany({
          where: { AND: [where, position] },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
          select: {
            id: true,
            fromStatus: true,
            toStatus: true,
            actorIdRelation: { select: { id: true, displayName: true } },
            createdAt: true,
          },
        }),
        tx.taskStatusHistory.count({ where }),
      ]);
      const items = rows.slice(0, query.limit),
        last = items.at(-1),
        hasMore = rows.length > query.limit;
      return historyResponse.parse({
        items: items.map((row) => ({
          id: row.id,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          actor: row.actorIdRelation,
          createdAt: row.createdAt.toISOString(),
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.createdAt, id: last.id }, binding) : null,
        },
      });
    });
  }
}
