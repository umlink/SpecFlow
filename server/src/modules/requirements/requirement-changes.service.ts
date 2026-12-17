import { archiveExtension, prototypeArchive } from '../attachments/prototype-format.js';
import { RESOURCE_FILE_BYTES } from '../attachments/attachment-limits.js';
import { snapshotSchema, sourceEntrySchema } from './dto/requirement-changes.dto.js';
import { readConfirmedClarifications } from './dto/requirements.dto.js';
import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { prototypeSemantics } from './prototype-semantics.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { jobHandler } from '../jobs/job-handler.js';
import type { JobCommit } from '../jobs/job-handler.js';
import { JobsScheduler } from '../jobs/jobs.scheduler.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { queueRequirementWebhook } from '../projects/requirement-webhook.job.js';

export type RequirementChangeScope = {
  tenantId: string;
  projectId: string;
  requirementId: string;
};
type Sql = Prisma.TransactionClient;

const sourceKindSchema = z.enum(['requirement', 'prd', 'prototype']);
const sourceActionSchema = z.enum(['update', 'add', 'replace', 'delete']);
const notificationPayloadSchema = z.strictObject({
  tenantId: z.uuid(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  lastRevision: z.number().int().positive(),
});
const dueNotificationBufferSchema = z.array(
  z.strictObject({
    tenantId: z.uuid(),
    projectId: z.uuid(),
    requirementId: z.uuid(),
    // MySQL returns UNSIGNED INT columns as bigint through raw queries.
    lastRevision: z.coerce.number().int().positive(),
  }),
);
const lockedNotificationBufferSchema = z.array(
  z.strictObject({
    // See dueNotificationBufferSchema: normalize raw MySQL integers at the boundary.
    firstRevision: z.coerce.number().int(),
    lastRevision: z.coerce.number().int(),
    lastChangedAt: z.date(),
    notifyAfter: z.date(),
    actorIdsJson: z.unknown(),
  }),
);

function notificationTime(value: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')} (${timezone})`;
}

export type RequirementChangeInput = {
  lifecycle?: 'transition' | 'cancel' | 'reopen';
  previousStatus?: string;
  sourceKind: z.infer<typeof sourceKindSchema>;
  action: z.infer<typeof sourceActionSchema>;
  changedFields: readonly string[];
  resourceId?: string | null;
  sourceName?: string | null;
};

function errorCode(error: unknown) {
  if (!(error instanceof BusinessError)) return null;
  const response = error.getResponse();
  return typeof response === 'object' && response && 'code' in response
    ? String(response.code)
    : null;
}

function sourceHash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function noticeChange(row: {
  id: string;
  revision: number;
  sourceKind: string;
  resourceId: string | null;
  sourceName: string | null;
  action: string;
  changedFieldsJson: unknown;
  createdAt: Date;
}) {
  return {
    id: row.id,
    revision: row.revision,
    sourceKind: sourceKindSchema.parse(row.sourceKind),
    resourceId: row.resourceId,
    sourceName: row.sourceName,
    action: sourceActionSchema.parse(row.action),
    changedFields: z.array(z.string()).catch([]).parse(row.changedFieldsJson),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class RequirementChangesService implements OnModuleInit {
  private readonly logger = new Logger(RequirementChangesService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
    private readonly scheduler: JobsScheduler,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.scheduler.register('requirement_change_notification', this.handler());
  }

  private async requirement(tx: Sql, scope: RequirementChangeScope, lock = false) {
    const [row] = z
      .array(
        z.object({
          id: z.string(),
          title: z.string(),
          status: z.string(),
          descriptionMd: z.string().nullable(),
          acceptanceCriteriaMd: z.string().nullable(),
          // MySQL can return raw JSON columns as serialized text.
          clarifications: z.preprocess(
            (value): unknown => (typeof value === 'string' ? JSON.parse(value) : value),
            z.unknown(),
          ),
          contentChangeRevision: z.coerce.number().int().nonnegative(),
          currentSourceSnapshotId: z.string().nullable(),
        }),
      )
      .parse(
        await tx.$queryRaw`SELECT id,title,status,description_md AS descriptionMd,acceptance_criteria_md AS acceptanceCriteriaMd,
      clarifications_json AS clarifications,
      content_change_revision AS contentChangeRevision,current_source_snapshot_id AS currentSourceSnapshotId
      FROM requirements WHERE id=${scope.requirementId} AND tenant_id=${scope.tenantId} AND project_id=${scope.projectId}
      ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }

  private snapshotRequirement(row: Awaited<ReturnType<RequirementChangesService['requirement']>>) {
    const confirmedClarifications = readConfirmedClarifications(row.clarifications);
    return {
      title: row.title,
      descriptionMd: row.descriptionMd,
      acceptanceCriteriaMd: row.acceptanceCriteriaMd,
      ...(confirmedClarifications.length ? { confirmedClarifications } : {}),
    };
  }

  private async manifest(tx: Sql, scope: RequirementChangeScope) {
    const resources = await tx.requirementResources.findMany({
      where: {
        tenantId: scope.tenantId,
        projectId: scope.projectId,
        requirementId: scope.requirementId,
        nodeType: 'file',
        category: { in: ['prd', 'prototype'] },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        category: true,
        name: true,
        attachmentId: true,
        contentRevision: true,
      },
    });
    const attachmentIds = resources.flatMap((item) =>
      item.attachmentId ? [item.attachmentId] : [],
    );
    const attachments = attachmentIds.length
      ? await tx.attachments.findMany({
          where: {
            id: { in: attachmentIds },
            tenantId: scope.tenantId,
            projectId: scope.projectId,
          },
          select: { id: true, sha256: true, mimeType: true, originalName: true },
        })
      : [];
    const byAttachment = new Map(attachments.map((attachment) => [attachment.id, attachment]));
    return resources.map((resource) =>
      sourceEntrySchema.parse({
        resourceId: resource.id,
        kind: resource.category,
        name: resource.name,
        attachmentId: resource.attachmentId,
        contentRevision: resource.contentRevision,
        sha256: resource.attachmentId
          ? (byAttachment.get(resource.attachmentId)?.sha256 ?? null)
          : null,
        mimeType: resource.attachmentId
          ? (byAttachment.get(resource.attachmentId)?.mimeType ?? null)
          : null,
        originalName: resource.attachmentId
          ? (byAttachment.get(resource.attachmentId)?.originalName ?? null)
          : null,
      }),
    );
  }

  /** Called by the authorized requirement/resource write transaction after the effective content write. */
  async record(
    tx: Sql,
    actor: Actor,
    scope: RequirementChangeScope,
    input: RequirementChangeInput,
  ) {
    const change = {
      sourceKind: sourceKindSchema.parse(input.sourceKind),
      action: sourceActionSchema.parse(input.action),
      changedFields: [...new Set(input.changedFields)].sort(),
      resourceId: input.resourceId ?? null,
      sourceName: input.sourceName ?? null,
    };
    const requirement = await this.requirement(tx, scope, true);
    const sources = await this.manifest(tx, scope);
    const revision = requirement.contentChangeRevision + 1;
    const snapshotJson = {
      schemaVersion: 1 as const,
      contentChangeRevision: revision,
      requirement: this.snapshotRequirement(requirement),
      sources,
    };
    const last = await tx.requirementSourceSnapshots.findFirst({
      where: scope,
      orderBy: { seq: 'desc' },
      select: { seq: true },
    });
    const snapshotId = newId();
    await tx.requirementSourceSnapshots.createMany({
      data: {
        id: snapshotId,
        ...scope,
        seq: (last?.seq ?? 0) + 1,
        parentSourceSnapshotId: requirement.currentSourceSnapshotId,
        contentHash: sourceHash({
          requirement: snapshotJson.requirement,
          sources: sources.map(({ name: _name, ...source }) => source),
        }),
        snapshotJson,
        origin: 'content_change',
        actorId: actor.userId,
      },
    });
    if (sources.length) {
      await tx.attachmentReferences.createMany({
        skipDuplicates: true,
        data: sources.flatMap((source) =>
          source.attachmentId
            ? [
                {
                  id: newId(),
                  tenantId: scope.tenantId,
                  projectId: scope.projectId,
                  attachmentId: source.attachmentId,
                  documentType: 'requirement_source_snapshot',
                  documentId: snapshotId,
                  referenceType: 'mount',
                  createdBy: actor.userId,
                },
              ]
            : [],
        ),
      });
    }
    // Snapshot bookkeeping must preserve the timestamp of the effective business write.
    await tx.$executeRaw`UPDATE requirements SET content_change_revision=${revision},current_source_snapshot_id=${snapshotId}
      WHERE id=${requirement.id} AND tenant_id=${scope.tenantId} AND project_id=${scope.projectId}`;
    await tx.requirementContentChanges.createMany({
      data: {
        id: newId(),
        ...scope,
        revision,
        sourceKind: change.sourceKind,
        action: change.action,
        resourceId: change.resourceId,
        sourceName: change.sourceName,
        changedFieldsJson: change.changedFields,
        beforeSnapshotId: requirement.currentSourceSnapshotId,
        afterSnapshotId: snapshotId,
        actorId: actor.userId,
      },
    });
    const buffer = await tx.requirementChangeNotificationBuffers.findUnique({
      where: { requirementId: scope.requirementId },
      select: { firstRevision: true, actorIdsJson: true },
    });
    const actorIds = new Set(
      z
        .array(z.uuid())
        .catch([])
        .parse(buffer?.actorIdsJson ?? []),
    );
    actorIds.add(actor.userId);
    await tx.$executeRaw`
      INSERT INTO requirement_change_notification_buffers(
        tenant_id,project_id,requirement_id,first_revision,last_revision,last_changed_at,notify_after,actor_ids_json
      ) VALUES(
        ${scope.tenantId},${scope.projectId},${scope.requirementId},${buffer?.firstRevision ?? revision},${revision},
        UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 15 MINUTE),${JSON.stringify([...actorIds].sort())}
      ) ON DUPLICATE KEY UPDATE
        last_revision=VALUES(last_revision),last_changed_at=VALUES(last_changed_at),notify_after=VALUES(notify_after),actor_ids_json=VALUES(actor_ids_json)`;
    await queueRequirementWebhook(tx, scope, requirement.status, revision, input);
    return { revision, snapshotId };
  }

  /** Requirement creation establishes a silent revision-zero source baseline. */
  async initialize(tx: Sql, actor: Actor, scope: RequirementChangeScope) {
    const requirement = await this.requirement(tx, scope, true);
    if (requirement.currentSourceSnapshotId) return requirement.currentSourceSnapshotId;
    const snapshotId = newId();
    const sources = await this.manifest(tx, scope);
    const snapshotJson = {
      schemaVersion: 1 as const,
      contentChangeRevision: 0,
      requirement: this.snapshotRequirement(requirement),
      sources,
    };
    await tx.requirementSourceSnapshots.createMany({
      data: {
        id: snapshotId,
        ...scope,
        seq: 0,
        contentHash: sourceHash(snapshotJson),
        snapshotJson,
        origin: 'initial',
        actorId: actor.userId,
      },
    });
    await tx.$executeRaw`UPDATE requirements SET current_source_snapshot_id=${snapshotId}
      WHERE id=${requirement.id} AND tenant_id=${scope.tenantId} AND project_id=${scope.projectId}`;
    return snapshotId;
  }

  /** Retain the old immutable source before its live resource reference is replaced or removed. */
  async retainCurrentSourceAttachments(tx: Sql, actor: Actor, scope: RequirementChangeScope) {
    const requirement = await this.requirement(tx, scope, true);
    const snapshotId = requirement.currentSourceSnapshotId;
    if (!snapshotId) return;
    const snapshot = await tx.requirementSourceSnapshots.findFirst({
      where: { ...scope, id: snapshotId },
      select: { snapshotJson: true },
    });
    const parsed = snapshotSchema.safeParse(snapshot?.snapshotJson);
    if (!parsed.success) return;
    const attachmentIds = [
      ...new Set(
        parsed.data.sources.flatMap((source) => (source.attachmentId ? [source.attachmentId] : [])),
      ),
    ];
    if (!attachmentIds.length) return;
    await tx.attachmentReferences.createMany({
      skipDuplicates: true,
      data: attachmentIds.map((attachmentId) => ({
        id: newId(),
        tenantId: scope.tenantId,
        projectId: scope.projectId,
        attachmentId,
        documentType: 'requirement_source_snapshot',
        documentId: snapshotId,
        referenceType: 'mount',
        createdBy: actor.userId,
      })),
    });
  }

  async context(actor: Actor, scope: RequirementChangeScope) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await this.requirement(tx, scope);
      const read = await tx.requirementChangeReads.findUnique({
        where: {
          requirementId_userId: { requirementId: scope.requirementId, userId: actor.userId },
        },
        select: { lastSeenRevision: true },
      });
      const fromRevision = read?.lastSeenRevision ?? 0;
      const rows =
        fromRevision >= requirement.contentChangeRevision
          ? []
          : await tx.requirementContentChanges.findMany({
              where: { ...scope, revision: { gt: fromRevision } },
              orderBy: { revision: 'asc' },
              take: 100,
              select: {
                id: true,
                revision: true,
                sourceKind: true,
                resourceId: true,
                sourceName: true,
                action: true,
                changedFieldsJson: true,
                createdAt: true,
              },
            });
      return {
        latestChangeRevision: requirement.contentChangeRevision,
        currentSourceSnapshotId: requirement.currentSourceSnapshotId,
        changeNotice: rows.length
          ? {
              fromRevision,
              toRevision: rows.at(-1)?.revision ?? fromRevision,
              changes: rows.map(noticeChange),
            }
          : null,
      };
    });
  }

  async markRead(actor: Actor, scope: RequirementChangeScope, revision: number) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await this.requirement(tx, scope, true);
      if (
        !Number.isInteger(revision) ||
        revision < 0 ||
        revision > requirement.contentChangeRevision
      )
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      await tx.$executeRaw`
        INSERT INTO requirement_change_reads(tenant_id,project_id,requirement_id,user_id,last_seen_revision,seen_at)
        VALUES(${scope.tenantId},${scope.projectId},${scope.requirementId},${actor.userId},${revision},UTC_TIMESTAMP(3))
        ON DUPLICATE KEY UPDATE last_seen_revision=GREATEST(last_seen_revision,VALUES(last_seen_revision)),seen_at=UTC_TIMESTAMP(3)`;
      return this.contextInTransaction(tx, actor, scope, requirement.contentChangeRevision);
    });
  }

  private async contextInTransaction(
    tx: Sql,
    actor: Actor,
    scope: RequirementChangeScope,
    latestChangeRevision: number,
  ) {
    const read = await tx.requirementChangeReads.findUnique({
      where: { requirementId_userId: { requirementId: scope.requirementId, userId: actor.userId } },
      select: { lastSeenRevision: true },
    });
    const rows =
      (read?.lastSeenRevision ?? 0) >= latestChangeRevision
        ? []
        : await tx.requirementContentChanges.findMany({
            where: { ...scope, revision: { gt: read?.lastSeenRevision ?? 0 } },
            orderBy: { revision: 'asc' },
            take: 100,
            select: {
              id: true,
              revision: true,
              sourceKind: true,
              resourceId: true,
              sourceName: true,
              action: true,
              changedFieldsJson: true,
              createdAt: true,
            },
          });
    const fromRevision = read?.lastSeenRevision ?? 0;
    return {
      latestChangeRevision,
      currentSourceSnapshotId: (
        await tx.requirements.findUniqueOrThrow({
          where: { id: scope.requirementId },
          select: { currentSourceSnapshotId: true },
        })
      ).currentSourceSnapshotId,
      changeNotice: rows.length
        ? {
            fromRevision,
            toRevision: rows.at(-1)?.revision ?? fromRevision,
            changes: rows.map(noticeChange),
          }
        : null,
    };
  }

  async snapshot(actor: Actor, scope: RequirementChangeScope, snapshotId?: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await this.requirement(tx, scope);
      const id = snapshotId ?? requirement.currentSourceSnapshotId;
      if (!id) throw new BusinessError(409, 'SOURCE_SNAPSHOT_UNAVAILABLE');
      const row = await tx.requirementSourceSnapshots.findFirst({ where: { ...scope, id } });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      const parsed = snapshotSchema.safeParse(row.snapshotJson);
      return {
        snapshotId: row.id,
        contentHash: row.contentHash,
        legacy: !parsed.success,
        contentChangeRevision: parsed.success ? parsed.data.contentChangeRevision : null,
        requirement: parsed.success ? parsed.data.requirement : null,
        sources: parsed.success ? parsed.data.sources : [],
      };
    });
  }

  async history(
    actor: Actor,
    scope: RequirementChangeScope,
    query: { fromRevision: number; toRevision?: number; afterRevision?: number; limit: number },
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await this.requirement(tx, scope);
      const toRevision = query.toRevision ?? requirement.contentChangeRevision;
      const after = query.afterRevision ?? query.fromRevision;
      if (
        query.fromRevision > toRevision ||
        toRevision > requirement.contentChangeRevision ||
        after < query.fromRevision ||
        after > toRevision
      )
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      const rows = await tx.requirementContentChanges.findMany({
        where: { ...scope, revision: { gt: after, lte: toRevision } },
        orderBy: { revision: 'asc' },
        take: query.limit + 1,
      });
      const items = rows.slice(0, query.limit).map(noticeChange);
      const hasMore = rows.length > query.limit;
      return {
        latestChangeRevision: requirement.contentChangeRevision,
        fromRevision: query.fromRevision,
        toRevision,
        items,
        pageInfo: { hasMore, nextAfterRevision: hasMore ? (items.at(-1)?.revision ?? null) : null },
      };
    });
  }

  async resolveSnapshotSources(
    actor: Actor,
    scope: RequirementChangeScope,
    signal: AbortSignal,
    snapshotId?: string | null,
    options: { resourceId?: string; rawPrototype?: boolean } = {},
  ) {
    const snapshot = await this.db.$transaction(async (tx) => {
      await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
      const requirement = await this.requirement(tx, scope);
      const id = snapshotId ?? requirement.currentSourceSnapshotId;
      if (!id) throw new BusinessError(409, 'SOURCE_SNAPSHOT_UNAVAILABLE');
      const row = await tx.requirementSourceSnapshots.findFirst({
        where: { ...scope, id },
        select: { id: true, snapshotJson: true },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return { id: row.id, snapshot: snapshotSchema.safeParse(row.snapshotJson) };
    });
    if (!snapshot.snapshot.success) {
      return {
        id: snapshot.id,
        legacy: true,
        documents: [],
        missing: [] as { name: string; reason: string }[],
      };
    }
    const documents: {
      id: string;
      kind: 'prd' | 'prototype';
      name: string;
      text: string;
      bytes: Buffer;
      mimeType: string;
    }[] = [];
    const missing: { resourceId: string; name: string; reason: string }[] = [];
    for (const source of snapshot.snapshot.data.sources) {
      if (options.resourceId && source.resourceId !== options.resourceId) continue;
      if (!source.attachmentId) {
        missing.push({
          resourceId: source.resourceId,
          name: source.name,
          reason: 'SOURCE_ATTACHMENT_MISSING',
        });
        continue;
      }
      try {
        const content = await this.attachments.content(
          actor,
          scope.tenantId,
          scope.projectId,
          source.attachmentId,
          signal,
        );
        const suffix = content.originalName
          .slice(content.originalName.lastIndexOf('.'))
          .toLowerCase();
        if (
          (source.kind === 'prd' && (content.mimeType !== 'text/markdown' || suffix !== '.md')) ||
          (source.kind === 'prototype' &&
            !(
              (content.mimeType === 'text/html' && suffix === '.html') ||
              prototypeArchive(content.originalName)?.mime === content.mimeType
            ))
        ) {
          content.stream.destroy();
          throw new BusinessError(
            400,
            'INVALID_FILE_TYPE',
            `Unsupported source format: ${source.name}`,
          );
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const limit = RESOURCE_FILE_BYTES[source.kind];
        try {
          for await (const chunk of content.stream) {
            if (!Buffer.isBuffer(chunk) || (size += chunk.length) > limit)
              throw new BusinessError(413, 'FILE_TOO_LARGE');
            chunks.push(chunk);
          }
        } finally {
          content.stream.destroy();
        }
        const bytes = Buffer.concat(chunks);
        const binaryPrototype = archiveExtension(content.mimeType) !== undefined;
        let raw = binaryPrototype ? '' : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (binaryPrototype && !options.rawPrototype)
          raw = await this.attachments.prototypeText(
            actor,
            scope.tenantId,
            scope.projectId,
            source.attachmentId,
            undefined,
            signal,
          );
        documents.push({
          id: source.resourceId,
          bytes,
          mimeType: content.mimeType,
          kind: source.kind,
          name: source.name,
          text:
            source.kind === 'prototype' && !options.rawPrototype ? prototypeSemantics(raw) : raw,
        });
      } catch (error) {
        if (
          error instanceof BusinessError &&
          ['NOT_FOUND', 'ATTACHMENT_UNAVAILABLE'].includes(errorCode(error) ?? '')
        ) {
          // A revoked project membership or deleted requirement may also surface
          // through attachment access as 404. Recheck the authoritative scope
          // before treating only the historical file as unavailable.
          await this.db.$transaction(async (tx) => {
            await this.access.project(actor, scope.tenantId, scope.projectId, { tx });
            await this.requirement(tx, scope);
          });
          missing.push({
            resourceId: source.resourceId,
            name: source.name,
            reason: errorCode(error) ?? 'NOT_FOUND',
          });
          continue;
        }
        throw error;
      }
    }
    await this.access.project(actor, scope.tenantId, scope.projectId);
    return {
      id: snapshot.id,
      legacy: false,
      requirement: snapshot.snapshot.data.requirement,
      contentChangeRevision: snapshot.snapshot.data.contentChangeRevision,
      documents,
      missing,
    };
  }

  @Interval('requirement-change-notification-scan', 60_000)
  async tick() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    try {
      await this.enqueueDue();
    } catch {
      this.logger.warn({ event: 'requirement_change_notification_enqueue_failed' });
    }
  }

  async enqueueDue() {
    const rows = dueNotificationBufferSchema.parse(
      await this.db.$queryRaw<
        unknown[]
      >`SELECT tenant_id AS tenantId,project_id AS projectId,requirement_id AS requirementId,last_revision AS lastRevision
      FROM requirement_change_notification_buffers WHERE notify_after<=UTC_TIMESTAMP(3)
      ORDER BY notify_after,requirement_id LIMIT 200`,
    );
    if (!rows.length) return;
    const due = rows.map((row) => ({
      row,
      key: `requirement_change:${row.requirementId}:${row.lastRevision}`,
    }));
    const failed = new Set(
      (
        await this.db.jobs.findMany({
          where: { dedupeKey: { in: due.map((item) => item.key) }, status: 'failed' },
          select: { dedupeKey: true },
        })
      ).flatMap((job) => (job.dedupeKey ? [job.dedupeKey] : [])),
    );
    const failedRows = due.filter((item) => failed.has(item.key)).map((item) => item.row);
    const queued = due.filter((item) => !failed.has(item.key));
    if (failedRows.length)
      await this.db.$executeRaw`DELETE FROM requirement_change_notification_buffers
        WHERE (requirement_id,last_revision) IN (${Prisma.join(
          failedRows.map((row) => Prisma.sql`(${row.requirementId},${row.lastRevision})`),
        )})`;
    if (queued.length)
      await this.db.jobs.createMany({
        skipDuplicates: true,
        data: queued.map(({ row, key }) => ({
          id: newId(),
          type: 'requirement_change_notification',
          payloadJson: row,
          status: 'pending',
          runAt: new Date(),
          dedupeKey: key,
        })),
      });
  }

  private async commitNotification(tx: Sql, payload: z.infer<typeof notificationPayloadSchema>) {
    // Match the save path and NotificationsService lock order: scope, requirement,
    // then the per-requirement buffer. This prevents send/save lock inversion.
    await tx.$queryRaw`SELECT id FROM tenants WHERE id=${payload.tenantId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM projects WHERE id=${payload.projectId} AND tenant_id=${payload.tenantId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM requirements WHERE id=${payload.requirementId} AND tenant_id=${payload.tenantId} AND project_id=${payload.projectId} FOR UPDATE`;
    const [buffer] = lockedNotificationBufferSchema.parse(
      await tx.$queryRaw<unknown[]>`
          SELECT first_revision AS firstRevision,last_revision AS lastRevision,last_changed_at AS lastChangedAt,notify_after AS notifyAfter,actor_ids_json AS actorIdsJson
          FROM requirement_change_notification_buffers WHERE requirement_id=${payload.requirementId}
            AND notify_after<=UTC_TIMESTAMP(3) FOR UPDATE`,
    );
    if (!buffer || buffer.lastRevision !== payload.lastRevision) return;
    const requirement = await tx.requirements.findFirst({
      where: {
        id: payload.requirementId,
        tenantId: payload.tenantId,
        projectId: payload.projectId,
      },
      select: { id: true, title: true },
    });
    if (!requirement) return;
    const actorIds = z.array(z.uuid()).catch([]).parse(buffer.actorIdsJson);
    const recipients = z.array(z.object({ userId: z.string() })).parse(
      await tx.$queryRaw`
          SELECT DISTINCT candidate.user_id AS userId FROM (
            SELECT created_by AS user_id FROM requirements WHERE id=${payload.requirementId}
            UNION ALL SELECT assignee_id FROM requirements WHERE id=${payload.requirementId} AND assignee_id IS NOT NULL
            UNION ALL SELECT assignee_id FROM tasks WHERE tenant_id=${payload.tenantId} AND project_id=${payload.projectId}
              AND requirement_id=${payload.requirementId} AND assignee_id IS NOT NULL
            UNION ALL SELECT assignee_id FROM test_cases WHERE tenant_id=${payload.tenantId} AND project_id=${payload.projectId}
              AND requirement_id=${payload.requirementId} AND assignee_id IS NOT NULL
          ) candidate
          WHERE candidate.user_id NOT IN (${Prisma.join(actorIds.length ? actorIds : ['00000000-0000-0000-0000-000000000000'])})`,
    );
    const changes = await tx.requirementContentChanges.findMany({
      where: {
        tenantId: payload.tenantId,
        projectId: payload.projectId,
        requirementId: payload.requirementId,
        revision: { gte: buffer.firstRevision, lte: buffer.lastRevision },
      },
      orderBy: { revision: 'asc' },
      select: { sourceKind: true, sourceName: true, changedFieldsJson: true, createdAt: true },
    });
    const summary = changes
      .map((change) => {
        const label =
          change.sourceName ??
          (change.sourceKind === 'requirement' ? '需求正文' : change.sourceKind);
        const fields = z.array(z.string()).catch([]).parse(change.changedFieldsJson).join('、');
        return fields ? `${label}（${fields}）` : label;
      })
      .filter((value, index, array) => array.indexOf(value) === index)
      .join('；');
    const timezone =
      (
        await tx.tenantSettings.findUnique({
          where: { tenantId: payload.tenantId },
          select: { timezone: true },
        })
      )?.timezone ?? 'Asia/Shanghai';
    const period = `变更时间：${notificationTime(changes[0]?.createdAt ?? buffer.lastChangedAt, timezone)} 至 ${notificationTime(buffer.lastChangedAt, timezone)}。`;
    // Keep the requested time range even when a large batch produces a long change summary.
    const body = summary
      ? period + summary.slice(0, Math.max(0, 500 - period.length))
      : period.slice(0, 500);
    const recipientIds = recipients.map((recipient) => recipient.userId);
    // NotificationEvent validates a bounded recipient list. Keep one event identity
    // across chunks so a retry remains idempotent for every individual recipient.
    for (let start = 0; start < recipientIds.length; start += 300)
      await this.notifications.emit(tx, {
        eventId: `requirement_change:${payload.requirementId}:${buffer.firstRevision}:${buffer.lastRevision}`,
        tenantId: payload.tenantId,
        projectId: payload.projectId,
        type: 'requirement_content_changed',
        documentType: 'requirement',
        documentId: payload.requirementId,
        title: `需求内容已变更：${requirement.title}`.slice(0, 200),
        body,
        actorId: null,
        recipientIds: recipientIds.slice(start, start + 300),
      });
    await tx.requirementChangeNotificationBuffers.delete({
      where: { requirementId: payload.requirementId },
    });
  }

  handler() {
    return jobHandler({
      payload: notificationPayloadSchema,
      execute: (payload, { signal }) => {
        signal.throwIfAborted();
        const commit: JobCommit = async (tx) => {
          signal.throwIfAborted();
          await this.commitNotification(tx, payload);
        };
        return Promise.resolve(commit);
      },
    });
  }
}
