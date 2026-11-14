import {
  projectDocuments,
  mergeDocuments,
  readDocuments,
  resourceMarkdown,
} from '../../common/rich-text/rich-text.js';
import { replaceLabels } from '../labels/label-links.js';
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
  labelLinks: { select: { label: { select: { id: true, name: true, color: true } } } },
  id: true,
  code: true,
  projectId: true,
  title: true,
  priority: true,
  status: true,
  assigneeIdRelation: { select: { id: true, displayName: true } },
  iterationId: true,
  hasCloseSnapshot: true,
  version: true,
  createdByRelation: { select: { id: true, displayName: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.RequirementsSelect;
const detailSelect = {
  documents: true,
  ...summarySelect,
  descriptionMd: true,
  acceptanceCriteriaMd: true,
} satisfies Prisma.RequirementsSelect;
type Summary = Prisma.RequirementsGetPayload<{ select: typeof summarySelect }>;
type Detail = Prisma.RequirementsGetPayload<{ select: typeof detailSelect }>;
function summary(row: Summary) {
  return dto.requirementSummary.parse({
    labels: row.labelLinks.map((link) => link.label),
    id: row.id,
    code: row.code,
    projectId: row.projectId,
    title: row.title,
    priority: row.priority,
    status: row.status,
    assignee: row.assigneeIdRelation,
    iterationId: row.iterationId,
    hasCloseSnapshot: row.hasCloseSnapshot,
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
        labelId: query.labelId ?? null,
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
        ...(query.labelId ? { labelLinks: { some: { labelId: query.labelId } } } : {}),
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
        tx.requirements.findMany({
          where: { AND: [where, position] },
          select: summarySelect,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
        tx.requirements.count({ where }),
      ]);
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
  async responseInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
  ) {
    await this.access.project(actor, tenantId, projectId, { tx });
    const row = await tx.requirements.findFirst({
      where: { tenantId, projectId, id },
      select: detailSelect,
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return detail(row);
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.requirements.findFirst({
        where: { id, tenantId, projectId },
        select: detailSelect,
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return detail(row);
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
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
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
          await tx.requirementStatusHistory.create({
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
            const settings = await tx.tenantSettings.findUniqueOrThrow({
              where: { tenantId },
              select: { timezone: true },
            });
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
          if (body.labelIds?.length) {
            await replaceLabels(tx, tenantId, projectId, row.id, 'requirement', body.labelIds);
            return this.responseInTransaction(tx, actor, tenantId, projectId, row.id);
          }
          return detail(row);
        },
      );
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
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        const apply = async () => {
          await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
          await tx.$queryRaw`SELECT id FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
          const old = await tx.requirements.findFirst({
            where: { id, tenantId, projectId },
            select: { ...detailSelect, assigneeId: true },
          });
          if (!old) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (old.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (body.labelIds !== undefined)
            await replaceLabels(tx, tenantId, projectId, id, 'requirement', body.labelIds);
          const row = await tx.requirements.update({
            where: { id, version: body.version },
            data: {
              documents: mergeDocuments(
                body,
                ['descriptionMd', 'acceptanceCriteriaMd'],
                old.documents,
              ),
              ...(body.title === undefined ? {} : { title: body.title }),
              ...(body.descriptionMd === undefined ? {} : { descriptionMd: body.descriptionMd }),
              ...(body.acceptanceCriteriaMd === undefined
                ? {}
                : { acceptanceCriteriaMd: body.acceptanceCriteriaMd }),
              ...(body.priority === undefined ? {} : { priority: body.priority }),
              ...(body.assigneeId === undefined ? {} : { assigneeId: body.assigneeId }),
              version: { increment: 1 },
            },
            select: detailSelect,
          });
          const changedFields = [
            ...(old.title !== row.title ? ['title'] : []),
            ...(old.descriptionMd !== row.descriptionMd ? ['descriptionMd'] : []),
            ...(old.acceptanceCriteriaMd !== row.acceptanceCriteriaMd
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
          return detail(row);
        };
        if (!key) return apply();
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'requirement.update',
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
          dto.requirementResponse,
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
