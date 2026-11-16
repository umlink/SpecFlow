import {
  projectDocuments,
  mergeDocuments,
  readDocuments,
  resourceMarkdown,
} from '../../common/rich-text/rich-text.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import { isProjectManager } from '../access/project-permissions.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { inlineAttachmentReferences } from '../attachments/markdown-references.js';
import type { Actor } from '../identity/actor.js';
import { nextBusinessCode } from '../work-items/business-code.js';
import { qualifiedAssignee } from '../work-items/work-item-policy.js';
import * as dto from './dto/defects.dto.js';

type Tx = Prisma.TransactionClient;
type DefectQuery = z.infer<typeof dto.defectQuery>;

const summarySelect = {
  id: true,
  code: true,
  projectId: true,
  title: true,
  status: true,
  resolution: true,
  severity: true,
  scene: true,
  priority: true,
  requirementId: true,
  requirementCodeSnapshot: true,
  requirementTitleSnapshot: true,
  iterationId: true,
  iterationCodeSnapshot: true,
  iterationNameSnapshot: true,
  sourceTestCaseId: true,
  sourceCaseCodeSnapshot: true,
  sourceCaseTitleSnapshot: true,
  relatedTaskId: true,
  version: true,
  reporterIdRelation: { select: { id: true, displayName: true } },
  assigneeIdRelation: { select: { id: true, displayName: true } },
  createdByRelation: { select: { id: true, displayName: true } },
  requirementIdRelation: { select: { id: true, code: true, title: true } },
  iterationIdRelation: { select: { id: true, code: true, name: true } },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.DefectsSelect;

const detailSelect = {
  documents: true,
  ...summarySelect,
  descriptionMd: true,
  expectedMd: true,
  actualMd: true,
  reproStepsMd: true,
  environmentMd: true,
  resolutionReasonMd: true,
  latestCommitSha: true,
  latestBranch: true,
  latestPullRequestUrl: true,
  latestCiRunUrl: true,
  latestCiSummaryMd: true,
  latestCiClientName: true,
  latestCiReportedAt: true,
  startedAt: true,
  fixedAt: true,
  closedAt: true,
} satisfies Prisma.DefectsSelect;

type SummaryRow = Prisma.DefectsGetPayload<{ select: typeof summarySelect }>;
type DetailRow = Prisma.DefectsGetPayload<{ select: typeof detailSelect }>;

export function defectReferenceMarkdown(row: {
  documents?: unknown;
  descriptionMd: string | null;
  expectedMd: string | null;
  actualMd: string | null;
  reproStepsMd: string | null;
  environmentMd: string | null;
}) {
  const documents = readDocuments(row.documents);
  const references = [
    resourceMarkdown(documents.descriptionMd, row.descriptionMd),
    resourceMarkdown(documents.expectedMd, row.expectedMd),
    resourceMarkdown(documents.actualMd, row.actualMd),
    resourceMarkdown(documents.reproStepsMd, row.reproStepsMd),
    resourceMarkdown(documents.environmentMd, row.environmentMd),
  ].map((text) => inlineAttachmentReferences(text));
  const images = new Set(references.flatMap((ref) => ref.imageIds));
  const ids = new Set(references.flatMap((ref) => ref.ids));
  return [...ids].map((id) => `${images.has(id) ? '!' : ''}[](aiflow-attachment:${id})`).join('\n');
}

function summary(row: SummaryRow): z.infer<typeof dto.defectSummary> {
  return dto.defectSummary.parse({
    id: row.id,
    code: row.code,
    projectId: row.projectId,
    title: row.title,
    status: row.status,
    resolution: row.resolution,
    severity: row.severity,
    scene: row.scene,
    priority: row.priority,
    reporter: row.reporterIdRelation,
    assignee: row.assigneeIdRelation,
    requirement: row.requirementIdRelation,
    iteration: row.iterationIdRelation,
    requirementSnapshot:
      row.requirementCodeSnapshot || row.requirementTitleSnapshot
        ? { code: row.requirementCodeSnapshot, title: row.requirementTitleSnapshot }
        : null,
    iterationSnapshot:
      row.iterationCodeSnapshot || row.iterationNameSnapshot
        ? { code: row.iterationCodeSnapshot, name: row.iterationNameSnapshot }
        : null,
    source: row.sourceTestCaseId
      ? {
          testCaseId: row.sourceTestCaseId,
          caseCode: row.sourceCaseCodeSnapshot,
          caseTitle: row.sourceCaseTitleSnapshot,
        }
      : null,
    relatedTaskId: row.relatedTaskId,
    version: row.version,
    createdBy: row.createdByRelation,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function detail(row: DetailRow): z.infer<typeof dto.defectResponse> {
  return dto.defectResponse.parse({
    ...summary(row),
    documents: readDocuments(row.documents),
    descriptionMd: row.descriptionMd,
    expectedMd: row.expectedMd,
    actualMd: row.actualMd,
    reproStepsMd: row.reproStepsMd,
    environmentMd: row.environmentMd,
    resolutionReasonMd: row.resolutionReasonMd,
    latestFix:
      row.latestCiReportedAt ||
      row.latestCiSummaryMd ||
      row.latestCommitSha ||
      row.latestBranch ||
      row.latestPullRequestUrl ||
      row.latestCiRunUrl
        ? {
            commitSha: row.latestCommitSha,
            branch: row.latestBranch,
            pullRequestUrl: row.latestPullRequestUrl,
            ciRunUrl: row.latestCiRunUrl,
            summaryMd: row.latestCiSummaryMd,
            clientName: row.latestCiClientName,
            reportedAt: row.latestCiReportedAt?.toISOString() ?? null,
          }
        : null,
    startedAt: row.startedAt?.toISOString() ?? null,
    fixedAt: row.fixedAt?.toISOString() ?? null,
    closedAt: row.closedAt?.toISOString() ?? null,
  });
}

function keyInput(
  actor: Actor,
  tenantId: string,
  projectId: string,
  key: string,
  path: string,
  body: unknown,
) {
  return {
    tenantId,
    userId: actor.userId,
    scope: 'defect.create',
    key,
    method: 'POST',
    path: `/api/tenants/${tenantId}/projects/${projectId}${path}`,
    body,
  };
}

@Injectable()
export class DefectsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async activeMemberIds(tx: Tx, tenantId: string, projectId: string, ids: string[]) {
    if (!ids.length) return;
    const rows = await tx.projectMembers.findMany({
      where: {
        tenantId,
        projectId,
        status: 'active',
        userId: { in: ids },
        userIdRelation: { status: 'active' },
      },
      select: { userId: true },
    });
    if (rows.length !== new Set(ids).size)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'People must be project members.',
      );
  }

  private async requirementSnapshot(
    tx: Tx,
    tenantId: string,
    projectId: string,
    requirementId: string | null | undefined,
  ) {
    if (!requirementId) return null;
    const row = await tx.requirements.findFirst({
      where: { tenantId, projectId, id: requirementId },
      select: { id: true, code: true, title: true, iterationId: true },
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private async iterationSnapshot(
    tx: Tx,
    tenantId: string,
    projectId: string,
    iterationId: string | null | undefined,
  ) {
    if (!iterationId) return null;
    const row = await tx.iterations.findFirst({
      where: { tenantId, projectId, id: iterationId },
      select: { id: true, code: true, name: true },
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private async relatedTask(
    tx: Tx,
    tenantId: string,
    projectId: string,
    taskId: string | null | undefined,
  ) {
    if (!taskId) return null;
    const row = await tx.tasks.findFirst({
      where: { tenantId, projectId, id: taskId },
      select: { id: true },
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private async sourceCase(
    tx: Tx,
    tenantId: string,
    projectId: string,
    caseId: string | null | undefined,
  ) {
    if (!caseId) return null;
    const [row] = z
      .array(
        z.object({
          id: z.string(),
          code: z.string(),
          title: z.string(),
          requirementId: z.string(),
        }),
      )
      .parse(
        await tx.$queryRaw`SELECT id,code,title,requirement_id AS requirementId FROM test_cases
        WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${caseId} FOR UPDATE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private canManage(scope: ProjectContext, actor: Actor) {
    return isProjectManager(actor, scope) || scope.project.leaderId === actor.userId;
  }

  private canWrite(
    row: { reporterId: string; assigneeId: string | null },
    actor: Actor,
    manage: boolean,
  ) {
    return manage || row.reporterId === actor.userId || row.assigneeId === actor.userId;
  }

  private async responseInTransaction(tx: Tx, tenantId: string, projectId: string, id: string) {
    const row = await tx.defects.findFirst({
      where: { tenantId, projectId, id },
      select: detailSelect,
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return detail(row);
  }

  async list(actor: Actor, tenantId: string, projectId: string, query: DefectQuery) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      if (query.personScope === 'selected')
        await this.activeMemberIds(tx, tenantId, projectId, query.personIds ?? []);
      const { cursor: encodedCursor, ...filters } = query;
      const binding = {
        tenantId,
        projectId,
        resource: 'defects',
        userId: actor.userId,
        query: filters,
        sort: 'updatedAt_desc_id_desc',
      };
      const cursor = decodeCursor(encodedCursor, binding);
      const personFilter =
        query.personScope === 'assigned_to_me'
          ? { assigneeId: actor.userId }
          : query.personScope === 'reported_by_me'
            ? { reporterId: actor.userId }
            : query.personScope === 'selected' && query.personIds?.length
              ? query.personField === 'reporter'
                ? { reporterId: { in: query.personIds } }
                : { assigneeId: { in: query.personIds } }
              : {};
      const where: Prisma.DefectsWhereInput = {
        tenantId,
        projectId,
        ...personFilter,
        ...(query.sourceTestCaseId ? { sourceTestCaseId: query.sourceTestCaseId } : {}),
        ...(query.requirementIds?.length ? { requirementId: { in: query.requirementIds } } : {}),
        ...(query.iterationIds?.length ? { iterationId: { in: query.iterationIds } } : {}),
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.resolution?.length ? { resolution: { in: query.resolution } } : {}),
        ...(query.severity?.length ? { severity: { in: query.severity } } : {}),
        ...(query.scene?.length ? { scene: { in: query.scene } } : {}),
        ...(query.priority?.length ? { priority: { in: query.priority } } : {}),
        ...(query.keyword
          ? { OR: [{ code: { contains: query.keyword } }, { title: { contains: query.keyword } }] }
          : {}),
      };
      const position = cursor
        ? {
            OR: [{ updatedAt: { lt: cursor.at } }, { updatedAt: cursor.at, id: { lt: cursor.id } }],
          }
        : {};
      const [rows, total] = await Promise.all([
        tx.defects.findMany({
          where: { AND: [where, position] },
          select: summarySelect,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
        tx.defects.count({ where }),
      ]);
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      const hasMore = rows.length > query.limit;
      return dto.defectList.parse({
        items: items.map(summary),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
      });
    });
  }

  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      return this.responseInTransaction(tx, tenantId, projectId, id);
    });
  }

  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    body: z.infer<typeof dto.defectCreate>,
    key: string,
  ) {
    projectDocuments(body);
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      return idempotent(
        tx,
        keyInput(actor, tenantId, projectId, key, '/defects', body),
        dto.defectResponse,
        async () => {
          await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
          const source = await this.sourceCase(tx, tenantId, projectId, body.sourceTestCaseId);
          const derivedRequirementId = source?.requirementId ?? null;
          const requirementId = body.requirementId ?? derivedRequirementId;
          const requirement = await this.requirementSnapshot(
            tx,
            tenantId,
            projectId,
            requirementId,
          );
          const iterationId = body.iterationId ?? requirement?.iterationId ?? null;
          const iteration = await this.iterationSnapshot(tx, tenantId, projectId, iterationId);
          await this.relatedTask(tx, tenantId, projectId, body.relatedTaskId);
          if (source && body.requirementId && body.requirementId !== source.requirementId)
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'Test source requirement does not match.',
            );
          const now = new Date();
          const id = newId();
          const defect = await tx.defects.create({
            data: {
              id,
              code: await nextBusinessCode(tx, tenantId, projectId, 'D'),
              tenantId,
              projectId,
              requirementId,
              requirementCodeSnapshot: requirement?.code ?? null,
              requirementTitleSnapshot: requirement?.title ?? null,
              iterationId,
              iterationCodeSnapshot: iteration?.code ?? null,
              iterationNameSnapshot: iteration?.name ?? null,
              sourceTestCaseId: source?.id ?? null,
              sourceCaseCodeSnapshot: source?.code ?? null,
              sourceCaseTitleSnapshot: source?.title ?? null,
              title: body.title,
              descriptionMd: body.descriptionMd ?? null,
              expectedMd: body.expectedMd ?? null,
              actualMd: body.actualMd ?? null,
              reproStepsMd: body.reproStepsMd ?? null,
              environmentMd: body.environmentMd ?? null,
              documents: mergeDocuments(body, [
                'descriptionMd',
                'expectedMd',
                'actualMd',
                'reproStepsMd',
                'environmentMd',
              ]),
              severity: body.severity,
              // Preserve pre-scene request hashes; default only when persisting the new row.
              scene: body.scene ?? 'offline',
              priority: body.priority,
              status: 'reported',
              reporterId: actor.userId,
              assigneeId: body.assigneeId ?? null,
              relatedTaskId: body.relatedTaskId ?? null,
              createdBy: actor.userId,
              version: 0,
              createdAt: now,
              updatedAt: now,
            },
          });
          await tx.defectStatusHistories.create({
            data: {
              id: newId(),
              tenantId,
              projectId,
              defectId: id,
              defectVersion: 0,
              fromStatus: null,
              toStatus: 'reported',
              resolution: null,
              reasonMd: null,
              actorId: actor.userId,
              source: actor.personalTokenId ? 'mcp' : 'web',
              createdAt: now,
            },
          });
          const markdown = defectReferenceMarkdown(defect);
          if (body.attachments.mountIds.length || markdown)
            await this.attachments.syncReferences(
              tx,
              actor,
              { tenantId, projectId, documentType: 'defect', documentId: id },
              { mountIds: body.attachments.mountIds, markdown },
              scope,
            );
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'defect.create',
            objectType: 'defect',
            objectId: id,
            metadata: { code: defect.code, sourceTestCaseId: source?.id ?? null },
          });
          if (defect.assigneeId) {
            await this.notifications.emit(
              tx,
              {
                eventId: `defect.assigned.${id}.${defect.version}`,
                tenantId,
                projectId,
                type: 'defect_assigned',
                documentType: 'defect',
                documentId: id,
                title: defect.title,
                body: `缺陷 ${defect.code} 已指派给你。`,
                actorId: actor.userId,
                recipientIds: [defect.assigneeId],
              },
              { scope, documentType: 'defect', documentId: id },
            );
          }
          return this.responseInTransaction(tx, tenantId, projectId, id);
        },
      );
    });
  }

  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.defectPatch>,
  ) {
    projectDocuments(body);
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      await tx.$queryRaw`SELECT id FROM defects WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`;
      const current = await tx.defects.findFirst({
        where: { tenantId, projectId, id },
        select: {
          ...summarySelect,
          documents: true,
          reporterId: true,
          assigneeId: true,
          descriptionMd: true,
          expectedMd: true,
          actualMd: true,
          reproStepsMd: true,
          environmentMd: true,
        },
      });
      if (!current) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const manage = this.canManage(scope, actor);
      if (actor.personalTokenId && current.assigneeId !== actor.userId)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (!this.canWrite(current, actor, manage))
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (current.version !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      await qualifiedAssignee(tx, tenantId, projectId, body.assigneeId);
      const requirement =
        body.requirementId === undefined
          ? null
          : await this.requirementSnapshot(tx, tenantId, projectId, body.requirementId);
      if (body.requirementId !== undefined && current.sourceTestCaseId) {
        const source = await this.sourceCase(tx, tenantId, projectId, current.sourceTestCaseId);
        if (!source || source.requirementId !== body.requirementId)
          throw new BusinessError(
            400,
            commonErrorCodes.FIELD_VALIDATION,
            'Test source requirement does not match.',
          );
      }
      const iteration =
        body.iterationId === undefined
          ? null
          : await this.iterationSnapshot(tx, tenantId, projectId, body.iterationId);
      if (body.relatedTaskId !== undefined)
        await this.relatedTask(tx, tenantId, projectId, body.relatedTaskId);
      const updated = await tx.defects.update({
        where: { id, version: body.version },
        data: {
          documents: mergeDocuments(
            body,
            ['descriptionMd', 'expectedMd', 'actualMd', 'reproStepsMd', 'environmentMd'],
            current.documents,
          ),
          ...(body.title !== undefined ? { title: body.title } : {}),
          ...(body.descriptionMd !== undefined ? { descriptionMd: body.descriptionMd } : {}),
          ...(body.expectedMd !== undefined ? { expectedMd: body.expectedMd } : {}),
          ...(body.actualMd !== undefined ? { actualMd: body.actualMd } : {}),
          ...(body.reproStepsMd !== undefined ? { reproStepsMd: body.reproStepsMd } : {}),
          ...(body.environmentMd !== undefined ? { environmentMd: body.environmentMd } : {}),
          ...(body.severity !== undefined ? { severity: body.severity } : {}),
          ...(body.scene !== undefined ? { scene: body.scene } : {}),
          ...(body.priority !== undefined ? { priority: body.priority } : {}),
          ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
          ...(body.relatedTaskId !== undefined ? { relatedTaskId: body.relatedTaskId } : {}),
          ...(body.requirementId !== undefined
            ? {
                requirementId: body.requirementId,
                requirementCodeSnapshot: requirement?.code ?? null,
                requirementTitleSnapshot: requirement?.title ?? null,
              }
            : {}),
          ...(body.iterationId !== undefined
            ? {
                iterationId: body.iterationId,
                iterationCodeSnapshot: iteration?.code ?? null,
                iterationNameSnapshot: iteration?.name ?? null,
              }
            : {}),
          version: { increment: 1 },
        },
        select: {
          id: true,
          documents: true,
          descriptionMd: true,
          expectedMd: true,
          actualMd: true,
          reproStepsMd: true,
          environmentMd: true,
        },
      });
      if (
        body.attachments ||
        body.descriptionMd !== undefined ||
        body.expectedMd !== undefined ||
        body.actualMd !== undefined ||
        body.reproStepsMd !== undefined ||
        body.environmentMd !== undefined
      ) {
        const mountIds =
          body.attachments?.mountIds ??
          (
            await tx.attachmentReferences.findMany({
              where: {
                tenantId,
                projectId,
                documentType: 'defect',
                documentId: id,
                referenceType: 'mount',
              },
              select: { attachmentId: true },
            })
          ).map((ref) => ref.attachmentId);
        await this.attachments.syncReferences(
          tx,
          actor,
          { tenantId, projectId, documentType: 'defect', documentId: id },
          { mountIds, markdown: defectReferenceMarkdown(updated) },
          scope,
        );
      }
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'defect.update',
        objectType: 'defect',
        objectId: updated.id,
      });
      if (
        body.assigneeId !== undefined &&
        body.assigneeId !== current.assigneeId &&
        body.assigneeId
      ) {
        await this.notifications.emit(
          tx,
          {
            eventId: `defect.assigned.${id}.${body.version + 1}`,
            tenantId,
            projectId,
            type: 'defect_assigned',
            documentType: 'defect',
            documentId: id,
            title: current.title,
            body: `缺陷 ${current.code} 已指派给你。`,
            actorId: actor.userId,
            recipientIds: [body.assigneeId],
          },
          { scope, documentType: 'defect', documentId: id },
        );
      }
      return this.responseInTransaction(tx, tenantId, projectId, id);
    });
  }

  private async developerAssignee(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    expectedVersion?: number,
  ) {
    if (!actor.personalTokenId) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    // Current locking read: authorization is checked after the idempotency lock,
    // on both fresh writes and replay, and retained through business commit.
    const [current] = z
      .array(
        z.object({
          assigneeId: z.string().nullable(),
          version: z.union([z.number(), z.bigint()]).transform(Number),
        }),
      )
      .parse(
        await tx.$queryRaw`SELECT assignee_id AS assigneeId, version FROM defects
      WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`,
      );
    if (!current) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (current.assigneeId !== actor.userId)
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    // RR snapshots may predate this lock wait; compare the current version here,
    // rather than trusting a later Prisma snapshot read or update selector alone.
    if (expectedVersion !== undefined && current.version !== expectedVersion)
      throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
  }

  async transition(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.defectTransition>,
    key: string,
    origin?: 'developer-rest',
  ) {
    if (origin === 'developer-rest' && !actor.personalTokenId)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      if (actor.personalTokenId && body.to === 'closed')
        throw new BusinessError(
          403,
          commonErrorCodes.FORBIDDEN,
          'Defects must be closed manually after human retesting.',
        );
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'defect.transition',
          key,
          method: 'POST',
          path: `/api/tenants/${tenantId}/projects/${projectId}/defects/${id}/transition`,
          body:
            origin === 'developer-rest' ? { connectionTokenId: actor.personalTokenId, body } : body,
          validateReplay: async () => {
            if (origin === 'developer-rest')
              await this.developerAssignee(tx, actor, tenantId, projectId, id);
            const exists = await tx.defects.findFirst({
              where: { tenantId, projectId, id },
              select: { id: true },
            });
            if (!exists) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        dto.defectResponse,
        async () => {
          if (origin === 'developer-rest')
            await this.developerAssignee(tx, actor, tenantId, projectId, id, body.version);
          const current = await tx.defects.findFirst({
            where: { tenantId, projectId, id },
            select: {
              version: true,
              status: true,
              reporterId: true,
              assigneeId: true,
              resolution: true,
              resolutionReasonMd: true,
              startedAt: true,
              title: true,
              code: true,
            },
          });
          if (!current) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          const manage = this.canManage(scope, actor);
          if (!this.canWrite(current, actor, manage))
            throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
          if (current.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          const allowed = new Map<string, string[]>([
            ['reported', ['in_progress', 'closed']],
            ['in_progress', ['waiting_design', 'ready_for_retest', 'closed']],
            ['waiting_design', ['in_progress', 'closed']],
            ['ready_for_retest', ['closed', 'reopened']],
            ['reopened', ['in_progress', 'waiting_design', 'ready_for_retest', 'closed']],
            ['closed', ['reopened']],
          ]);
          if (!allowed.get(current.status)?.includes(body.to))
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'Invalid defect state transition.',
            );
          const resolution = body.resolution === undefined ? current.resolution : body.resolution;
          if (body.to === 'waiting_design' && resolution !== 'design_change_required')
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'Design confirmation is required.',
            );
          if (body.to === 'ready_for_retest' && resolution !== 'fixed')
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'A fixed resolution is required.',
            );
          if (body.to === 'closed' && !resolution)
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'A closing resolution is required.',
            );
          if (
            body.to === 'closed' &&
            resolution === 'fixed' &&
            current.status !== 'ready_for_retest'
          )
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'A fixed defect must be reported for retest before closing.',
            );
          if (
            body.to === 'closed' &&
            current.status === 'ready_for_retest' &&
            resolution !== 'fixed'
          )
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'A retest result must use the fixed resolution.',
            );
          const now = new Date();
          const version = body.version + 1;
          await tx.defects.update({
            where: { id, version: body.version },
            data: {
              status: body.to,
              resolution,
              resolutionReasonMd: body.reasonMd ?? current.resolutionReasonMd,
              startedAt: body.to === 'in_progress' && !current.startedAt ? now : undefined,
              fixedAt: body.to === 'ready_for_retest' ? now : undefined,
              closedAt: body.to === 'closed' ? now : body.to === 'reopened' ? null : undefined,
              version: { increment: 1 },
            },
          });
          await tx.defectStatusHistories.create({
            data: {
              id: newId(),
              tenantId,
              projectId,
              defectId: id,
              defectVersion: version,
              fromStatus: current.status,
              toStatus: body.to,
              resolution,
              reasonMd: body.reasonMd ?? null,
              actorId: actor.userId,
              source: origin ?? (actor.personalTokenId ? 'mcp' : 'web'),
              createdAt: now,
            },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'defect.transition',
            objectType: 'defect',
            objectId: id,
            metadata: { fromStatus: current.status, toStatus: body.to, resolution },
          });
          await this.notifications.emit(
            tx,
            {
              eventId: `defect.status.${id}.${version}`,
              tenantId,
              projectId,
              type: 'defect_status_changed',
              documentType: 'defect',
              documentId: id,
              title: current.title,
              body: `缺陷 ${current.code} 已变更为 ${body.to}。`,
              actorId: actor.userId,
              recipientIds: [
                current.reporterId,
                ...(current.assigneeId ? [current.assigneeId] : []),
              ],
            },
            { scope, documentType: 'defect', documentId: id },
          );
          return this.responseInTransaction(tx, tenantId, projectId, id);
        },
      );
    });
  }

  async reportFix(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.defectCiCallback>,
    key: string,
    origin?: 'developer-rest',
  ) {
    if (origin === 'developer-rest' && !actor.personalTokenId)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'defect.ci-callback',
          key,
          method: 'POST',
          path: `/api/tenants/${tenantId}/projects/${projectId}/defects/${id}/ci-callback`,
          body:
            origin === 'developer-rest' ? { connectionTokenId: actor.personalTokenId, body } : body,
          validateReplay: async () => {
            if (origin === 'developer-rest')
              await this.developerAssignee(tx, actor, tenantId, projectId, id);
            if (
              !(await tx.defects.findFirst({
                where: { tenantId, projectId, id },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        dto.defectResponse,
        async () => {
          if (origin === 'developer-rest')
            await this.developerAssignee(tx, actor, tenantId, projectId, id, body.version);
          const current = await tx.defects.findFirst({
            where: { tenantId, projectId, id },
            select: { ...detailSelect, reporterId: true, assigneeId: true },
          });
          if (!current) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          const manage = this.canManage(scope, actor);
          if (!this.canWrite(current, actor, manage))
            throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
          if (current.version !== body.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (
            body.result === 'fix_available' &&
            !['in_progress', 'reopened'].includes(current.status)
          )
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'Only active defects can report a fix.',
            );
          if (body.result === 'not_fixed' && !['in_progress', 'reopened'].includes(current.status))
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'Only active defects can report a failed fix.',
            );
          const now = new Date();
          const version = body.result === 'fix_available' ? body.version + 1 : body.version;
          await tx.defects.update({
            where: { id, version: body.version },
            data: {
              ...(body.result === 'fix_available'
                ? {
                    status: 'ready_for_retest',
                    resolution: 'fixed',
                    fixedAt: now,
                    version: { increment: 1 },
                  }
                : {}),
              latestCommitSha: body.commitSha ?? null,
              latestBranch: body.branch ?? null,
              latestPullRequestUrl: body.pullRequestUrl ?? null,
              latestCiRunUrl: body.ciRunUrl ?? null,
              latestCiSummaryMd: body.summaryMd ?? null,
              latestCiClientName: body.clientName ?? null,
              latestCiReportedAt: now,
              updatedAt: now,
            },
          });
          if (body.result === 'fix_available') {
            await tx.defectStatusHistories.create({
              data: {
                id: newId(),
                tenantId,
                projectId,
                defectId: id,
                defectVersion: version,
                fromStatus: current.status,
                toStatus: 'ready_for_retest',
                resolution: 'fixed',
                reasonMd: body.summaryMd ?? null,
                actorId: actor.userId,
                source: origin ?? (actor.personalTokenId ? 'mcp' : 'ci'),
                createdAt: now,
              },
            });
            await this.notifications.emit(
              tx,
              {
                eventId: `defect.ci-fixed.${id}.${version}`,
                tenantId,
                projectId,
                type: 'defect_status_changed',
                documentType: 'defect',
                documentId: id,
                title: current.title,
                body: `缺陷 ${current.code} 已修复，等待测试人员复测并手动关闭。`,
                actorId: actor.userId,
                recipientIds: [
                  current.reporterId,
                  ...(current.assigneeId ? [current.assigneeId] : []),
                ],
              },
              { scope, documentType: 'defect', documentId: id },
            );
          }
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'defect.ci_callback',
            objectType: 'defect',
            objectId: id,
            metadata: {
              result: body.result,
              clientName: body.clientName ?? null,
              checks: body.checks ?? [],
            },
          });
          return this.responseInTransaction(tx, tenantId, projectId, id);
        },
      );
    });
  }

  async history(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    query: { limit: number; cursor?: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
        tenantId,
        projectId,
        resource: 'defect-history',
        defectId: id,
        sort: 'createdAt_desc_id_desc',
      };
      const cursor = decodeCursor(query.cursor, binding);
      const where: Prisma.DefectStatusHistoriesWhereInput = {
        tenantId,
        projectId,
        defectId: id,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.at } },
                { createdAt: cursor.at, id: { lt: cursor.id } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.defectStatusHistories.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
          include: { actor: { select: { id: true, displayName: true } } },
        }),
        tx.defectStatusHistories.count({ where: { tenantId, projectId, defectId: id } }),
      ]);
      const items = rows.slice(0, query.limit);
      const last = items.at(-1);
      const hasMore = rows.length > query.limit;
      return dto.defectHistory.parse({
        items: items.map((row) => ({
          id: row.id,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          resolution: row.resolution,
          reasonMd: row.reasonMd,
          actor: row.actor,
          source: row.source,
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
