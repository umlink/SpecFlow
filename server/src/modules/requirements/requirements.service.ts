import { isDeepStrictEqual } from 'node:util';
import {
  projectDocuments,
  mergeDocuments,
  readDocuments,
  resourceMarkdown,
} from '../../common/rich-text/rich-text.js';
import { inlineAttachmentReferences } from '../attachments/markdown-references.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { businessCodeReplay, nextBusinessCode } from '../work-items/business-code.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { todayIn, calendarDate } from '../../common/utils/calendar.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RequirementChangesService } from './requirement-changes.service.js';
import { withInitialChangeTable } from './requirement-change-template.js';
import type { Actor } from '../identity/actor.js';
import { qualifiedAssignee, openIteration, scopeEvent } from '../work-items/work-item-policy.js';
import { taskStatusValues } from '../work-items/work-item-status.js';
import { historyQuery, historyResponse } from '../work-items/work-item.dto.js';
import * as dto from './dto/requirements.dto.js';
const summarySelect = {
  id: true,
  code: true,
  projectId: true,
  title: true,
  priority: true,
  status: true,
  assigneeIdRelation: { select: { id: true, displayName: true } },
  iterationId: true,
  version: true,
  createdByRelation: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RequirementsSelect;
const detailSelect = {
  clarifications: true,
  documents: true,
  ...summarySelect,
  descriptionMd: true,
  acceptanceCriteriaMd: true,
} satisfies Prisma.RequirementsSelect;
type Summary = Prisma.RequirementsGetPayload<{ select: typeof summarySelect }>;
type Detail = Prisma.RequirementsGetPayload<{ select: typeof detailSelect }>;
function summary(row: Summary) {
  return dto.requirementSummary.parse({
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
    clarifications: z.array(dto.clarification).parse(row.clarifications ?? []),
    documents: readDocuments(row.documents),
    descriptionMd: row.descriptionMd,
    acceptanceCriteriaMd: row.acceptanceCriteriaMd,
  };
}
// Parse each independent Markdown document before taking the reference union;
// an unclosed fence in one field must not hide images used in the other.
function referenceMarkdown(row: {
  documents?: unknown;
  descriptionMd: string | null;
  acceptanceCriteriaMd: string | null;
}) {
  const documents = readDocuments(row.documents);
  const references = [
    resourceMarkdown(documents.descriptionMd, row.descriptionMd),
    resourceMarkdown(documents.acceptanceCriteriaMd, row.acceptanceCriteriaMd),
  ].map((text) => inlineAttachmentReferences(text));
  const images = new Set(references.flatMap((ref) => ref.imageIds));
  const ids = new Set(references.flatMap((ref) => ref.ids));
  return [...ids].map((id) => `${images.has(id) ? '!' : ''}[](aiflow-attachment:${id})`).join('\n');
}
@Injectable()
export class RequirementsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
    private readonly changes: RequirementChangesService,
  ) {}
  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.requirementQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'requirements',
        ...(query.q ? { q: query.q } : {}),
        code: query.code ?? null,
        sort: 'updatedAt_desc_id_desc',
        status: query.status ?? null,
        priority: query.priority ?? null,
        assigneeId: query.assigneeId ?? null,
        unassigned: query.unassigned ?? false,
        iterationId: query.iterationId ?? null,
        unplanned: query.unplanned ?? false,
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where: Prisma.RequirementsWhereInput = {
        tenantId,
        projectId,
        ...(query.code ? { code: query.code } : {}),
        ...(query.q
          ? { OR: [{ title: { contains: query.q } }, { code: { contains: query.q } }] }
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
      const rows = await tx.requirements.findMany({
        where: { AND: [where, position] },
        select: summarySelect,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const total =
        !cursor && rows.length <= query.limit
          ? rows.length
          : await tx.requirements.count({ where });
      const items = rows.slice(0, query.limit),
        last = items.at(-1),
        hasMore = rows.length > query.limit;
      return {
        items: items.map(summary),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
      };
    });
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.requirements.findFirst({
        where: { id, tenantId, projectId },
        select: detailSelect,
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const changes = await tx.requirementContentChanges.findMany({
        where: { tenantId, projectId, requirementId: id },
        orderBy: { revision: 'desc' },
        take: 20,
        select: {
          revision: true,
          actor: { select: { displayName: true } },
          createdAt: true,
          changedFieldsJson: true,
          sourceName: true,
          action: true,
        },
      });
      return {
        ...detail(row),
        recentChanges: changes.map((change) => ({
          revision: change.revision,
          actor: change.actor.displayName,
          at: change.createdAt.toISOString(),
          fields: z.array(z.string()).parse(change.changedFieldsJson),
          sourceName: change.sourceName,
          action: change.action,
        })),
      };
    });
  }
  async taskSummary(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      if (
        !(await tx.requirements.findFirst({
          where: { tenantId, projectId, id },
          select: { id: true },
        }))
      )
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const rows = await tx.tasks.groupBy({
        by: ['status'],
        where: { tenantId, projectId, requirementId: id },
        _count: true,
      });
      const counts = { todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 };
      for (const status of taskStatusValues)
        counts[status] = rows.find((row) => row.status === status)?._count ?? 0;
      return { counts, dataAsOf: new Date().toISOString() };
    });
  }
  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof dto.requirementCreate>,
    key: string,
  ) {
    projectDocuments(body);
    return dbTransaction(this.db, async (tx) => {
      const authorizedScope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
      });
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'requirement.create',
          upgradeReplay: businessCodeReplay(tx, tenantId, projectId, 'R'),
          validateReplay: async (result) => {
            if (
              !(await tx.requirements.findFirst({
                where: { tenantId, projectId, id: result.id },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/requirements`,
          body: {
            ...body,
            descriptionMd: body.descriptionMd ?? null,
            assigneeId: body.assigneeId ?? null,
            iterationId: body.iterationId ?? null,
          },
        },
        dto.requirementResponse,
        async () => {
          await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
          await openIteration(tx, tenantId, projectId, body.iterationId);
          const [creator, settings] = await Promise.all([
            tx.users.findUniqueOrThrow({
              where: { id: actor.userId },
              select: { displayName: true },
            }),
            tx.tenantSettings.findUniqueOrThrow({
              where: { tenantId },
              select: { timezone: true },
            }),
          ]);
          const creationBody = dto.requirementCreate.parse(
            withInitialChangeTable(body, creator.displayName, settings.timezone),
          );
          const row = await tx.requirements.create({
            data: {
              id: newId(),
              code: await nextBusinessCode(tx, tenantId, projectId, 'R'),
              tenantId,
              projectId,
              title: body.title,
              descriptionMd: creationBody.descriptionMd ?? null,
              acceptanceCriteriaMd: body.acceptanceCriteriaMd ?? null,
              documents: mergeDocuments(creationBody, ['descriptionMd', 'acceptanceCriteriaMd']),
              priority: body.priority,
              assigneeId: body.assigneeId ?? null,
              iterationId: body.iterationId ?? null,
              createdBy: actor.userId,
            },
            select: detailSelect,
          });
          await tx.requirementStatusHistory.createMany({
            data: {
              id: newId(),
              tenantId,
              requirementId: row.id,
              fromStatus: null,
              toStatus: 'draft',
              actorId: actor.userId,
            },
          });
          if (row.iterationId) {
            await scopeEvent(tx, {
              tenantId,
              iterationId: row.iterationId,
              objectType: 'requirement',
              objectId: row.id,
              eventType: 'added',
              actorId: actor.userId,
              effectiveDate: calendarDate(todayIn(settings.timezone)),
            });
          }
          await this.attachments.syncReferences(
            tx,
            actor,
            { tenantId, projectId, documentType: 'requirement', documentId: row.id },
            { mountIds: body.attachments.mountIds, markdown: referenceMarkdown(row) },
            authorizedScope,
          );
          await this.changes.initialize(tx, actor, {
            tenantId,
            projectId,
            requirementId: row.id,
          });
          if (body.assigneeId)
            await this.notifications.emit(tx, {
              eventId: 'requirement.create.' + row.id,
              tenantId,
              projectId,
              type: 'task_assigned',
              documentType: 'requirement',
              documentId: row.id,
              title: row.title,
              actorId: actor.userId,
              recipientIds: [body.assigneeId],
            });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'requirement.create',
            objectType: 'requirement',
            objectId: row.id,
          });
          return detail(row);
        },
      );
    });
  }
  private patchResult(body: z.infer<typeof dto.requirementPatch>, value: unknown) {
    const result = dto.requirementUpdateResult.strip().parse(value);
    const documentFields = ['descriptionMd', 'acceptanceCriteriaMd'].filter(
      (field) => Object.hasOwn(body, field) || Object.hasOwn(body.documents ?? {}, field),
    );
    return dto.requirementUpdateResult.parse({
      id: result.id,
      version: result.version,
      updatedAt: result.updatedAt,
      ...(body.title === undefined ? {} : { title: result.title }),
      ...(body.priority === undefined ? {} : { priority: result.priority }),
      ...(body.assigneeId === undefined ? {} : { assignee: result.assignee }),
      ...(body.descriptionMd === undefined ? {} : { descriptionMd: result.descriptionMd }),
      ...(body.acceptanceCriteriaMd === undefined
        ? {}
        : { acceptanceCriteriaMd: result.acceptanceCriteriaMd }),
      ...(documentFields.length
        ? {
            documents: Object.fromEntries(
              documentFields.map((field) => [field, result.documents?.[field] ?? null]),
            ),
          }
        : {}),
    });
  }
  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.requirementPatch>,
    key?: string,
  ) {
    projectDocuments(body);
    return dbTransaction(
      this.db,
      async (tx) => {
        const authorizedScope = await this.access.project(actor, tenantId, projectId, {
          tx,
          write: true,
        });
        const apply = async () => {
          const assignee = await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
          const contentChanged =
            body.descriptionMd !== undefined ||
            body.acceptanceCriteriaMd !== undefined ||
            body.documents !== undefined;
          const needsContent = contentChanged || body.attachments !== undefined;
          const command = body.clarification;
          const [old] = z
            .array(
              z.object({
                id: z.string(),
                version: z.coerce.number().int().nonnegative(),
                priority: z.string(),
                title: z.string(),
                assigneeId: z.string().nullable(),
                descriptionMd: z.string().nullable().optional(),
                acceptanceCriteriaMd: z.string().nullable().optional(),
                documents: z.unknown().optional(),
                clarifications: z.unknown().optional(),
                prdVersion: z.coerce.number().int().nonnegative().optional(),
                status: z.string().optional(),
              }),
            )
            .parse(
              await tx.$queryRaw`SELECT id,version,title,priority,assignee_id AS assigneeId
            ${needsContent ? Prisma.sql`,documents_json AS documents,description_md AS descriptionMd,acceptance_criteria_md AS acceptanceCriteriaMd` : Prisma.empty}
            ${command ? Prisma.sql`,clarifications_json AS clarifications,prd_version AS prdVersion,status` : Prisma.empty}
            FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`,
            );
          if (!old) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (old.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          const updatedAt = new Date();
          let clarifications: z.infer<typeof dto.clarification>[] | undefined;
          let clarificationChange: string | undefined;
          if (command) {
            const { status, prdVersion } = z
              .object({ status: z.string(), prdVersion: z.number() })
              .parse(old);
            if (status === 'cancelled') throw new BusinessError(409, 'STATE_CONFLICT');
            clarifications = z.array(dto.clarification).parse(old.clarifications ?? []);
            if (command.action === 'raise') {
              if (
                clarifications.some((item) => !item.decision && item.question === command.question)
              )
                throw new BusinessError(409, 'STATE_CONFLICT');
              clarifications.push({
                id: newId(),
                question: command.question,
                source: command.source,
                raisedAt: updatedAt.toISOString(),
                raisedBy: actor.userId,
                decision: null,
                confirmedAt: null,
                confirmedBy: null,
                prdVersion: null,
              });
              clarificationChange = `提出待明确项：${command.question}`;
            } else {
              const item = clarifications.find((entry) => entry.id === command.id);
              if (!item || item.decision || prdVersion !== command.prdVersion)
                throw new BusinessError(409, 'SOURCE_CHANGED');
              Object.assign(item, {
                decision: command.decision,
                confirmedAt: updatedAt.toISOString(),
                confirmedBy: actor.userId,
                prdVersion,
              });
              clarificationChange = `确认待明确项：${item.question}`;
            }
          }
          const row = {
            ...old,
            title: body.title ?? old.title,
            descriptionMd:
              body.descriptionMd === undefined ? (old.descriptionMd ?? null) : body.descriptionMd,
            acceptanceCriteriaMd:
              body.acceptanceCriteriaMd === undefined
                ? (old.acceptanceCriteriaMd ?? null)
                : body.acceptanceCriteriaMd,
            documents: mergeDocuments(
              body,
              ['descriptionMd', 'acceptanceCriteriaMd'],
              old.documents,
            ),
            version: old.version + 1,
          };
          const changed = await tx.requirements.updateMany({
            where: { id, tenantId, projectId, version: body.version },
            data: {
              ...(contentChanged ? { documents: row.documents } : {}),
              ...(clarifications ? { clarifications } : {}),
              ...(body.title === undefined ? {} : { title: row.title }),
              ...(body.descriptionMd === undefined ? {} : { descriptionMd: row.descriptionMd }),
              ...(body.acceptanceCriteriaMd === undefined
                ? {}
                : { acceptanceCriteriaMd: row.acceptanceCriteriaMd }),
              ...(body.priority === undefined ? {} : { priority: body.priority }),
              ...(body.assigneeId === undefined ? {} : { assigneeId: body.assigneeId }),
              version: { increment: 1 },
              updatedAt,
            },
          });
          if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          const previousDocuments = readDocuments(old.documents);
          const changedFields = [
            ...(clarificationChange ? [clarificationChange] : []),
            ...(body.priority !== undefined && old.priority !== body.priority ? ['优先级'] : []),
            ...(body.assigneeId !== undefined && old.assigneeId !== body.assigneeId
              ? ['负责人']
              : []),
            ...(body.title !== undefined && old.title !== row.title ? ['title'] : []),
            ...((body.descriptionMd !== undefined && old.descriptionMd !== row.descriptionMd) ||
            !isDeepStrictEqual(previousDocuments.descriptionMd, row.documents.descriptionMd)
              ? ['descriptionMd']
              : []),
            ...((body.acceptanceCriteriaMd !== undefined &&
              old.acceptanceCriteriaMd !== row.acceptanceCriteriaMd) ||
            !isDeepStrictEqual(
              previousDocuments.acceptanceCriteriaMd,
              row.documents.acceptanceCriteriaMd,
            )
              ? ['acceptanceCriteriaMd']
              : []),
          ];
          if (
            body.attachments ||
            body.descriptionMd !== undefined ||
            body.acceptanceCriteriaMd !== undefined
          ) {
            const mountIds =
              body.attachments?.mountIds ??
              (
                await tx.attachmentReferences.findMany({
                  where: {
                    tenantId,
                    projectId,
                    documentType: 'requirement',
                    documentId: id,
                    referenceType: 'mount',
                  },
                  select: { attachmentId: true },
                })
              ).map((ref) => ref.attachmentId);
            await this.attachments.syncReferences(
              tx,
              actor,
              { tenantId, projectId, documentType: 'requirement', documentId: id },
              { mountIds, markdown: referenceMarkdown(row) },
              authorizedScope,
            );
          }
          if (changedFields.length)
            await this.changes.record(
              tx,
              actor,
              { tenantId, projectId, requirementId: id },
              {
                sourceKind: 'requirement',
                action: 'update',
                changedFields,
              },
            );
          if (body.assigneeId !== undefined && old.assigneeId !== body.assigneeId)
            await this.notifications.emit(tx, {
              eventId: `requirement.assignment.${id}.${row.version}`,
              tenantId,
              projectId,
              type: 'task_assigned',
              documentType: 'requirement',
              documentId: id,
              title: row.title,
              actorId: actor.userId,
              recipientIds: [old.assigneeId, body.assigneeId].filter(
                (id): id is string => id !== null,
              ),
            });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'requirement.update',
            objectType: 'requirement',
            objectId: id,
          });
          return this.patchResult(body, {
            id,
            version: row.version,
            updatedAt: updatedAt.toISOString(),
            title: row.title,
            priority: body.priority,
            assignee,
            descriptionMd: row.descriptionMd,
            acceptanceCriteriaMd: row.acceptanceCriteriaMd,
            documents: readDocuments(row.documents),
          });
        };
        if (!key) return apply();
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'requirement.update',
            upgradeReplay: (result) => Promise.resolve(this.patchResult(body, result)),
            key,
            method: 'PATCH',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${id}`,
            body,
            validateReplay: async () => {
              const exists = await tx.requirements.findFirst({
                where: { id, tenantId, projectId },
                select: { id: true },
              });
              if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            },
          },
          dto.requirementUpdateResult,
          apply,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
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
        !(await tx.requirements.findFirst({
          where: { tenantId, projectId, id },
          select: { id: true },
        }))
      )
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const binding = {
          tenantId,
          projectId,
          id,
          resource: 'requirement-history',
          sort: 'createdAt_desc_id_desc',
        },
        cursor = decodeCursor(query.cursor, binding),
        where = { tenantId, requirementId: id };
      const position = cursor
        ? {
            OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {};
      const [rows, total] = await Promise.all([
        tx.requirementStatusHistory.findMany({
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
        tx.requirementStatusHistory.count({ where }),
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
