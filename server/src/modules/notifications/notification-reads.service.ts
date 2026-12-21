import { notificationDocumentType } from './notification-event.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import {
  notificationQuerySchema,
  notificationPreferencesSchema,
} from './dto/notification-reads.dto.js';
import { notificationTypeSchema } from './notification-event.js';

const flag = z
  .union([z.boolean(), z.literal(0), z.literal(1), z.literal(0n), z.literal(1n)])
  .transform(Boolean);
const countSchema = z.array(
  z.object({ count: z.union([z.bigint(), z.number()]).transform(Number) }),
);
const rowSchema = z.object({
  id: z.string(),
  type: notificationTypeSchema,
  available: flag,
  title: z.string().nullable(),
  body: z.string().nullable(),
  projectId: z.string(),
  documentType: notificationDocumentType,
  documentId: z.string(),
  parentType: z.enum(['requirement', 'task', 'defect']).nullable(),
  parentId: z.string().nullable(),
  readAt: z.date().nullable(),
  createdAt: z.date(),
});

@Injectable()
export class NotificationReadsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  async list(actor: Actor, tenantId: string, query: z.infer<typeof notificationQuerySchema>) {
    const binding = {
      tenantId,
      userId: actor.userId,
      type: query.type ?? null,
      unread: query.unread ?? null,
    };
    const cursor = decodeCursor(query.cursor, binding);
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, protect: false });
      const filters = Prisma.sql`n.tenant_id=${tenantId} AND n.user_id=${actor.userId}
        ${query.type ? Prisma.sql`AND n.type=${query.type}` : Prisma.empty}
        ${query.unread === undefined ? Prisma.empty : query.unread ? Prisma.sql`AND n.read_at IS NULL` : Prisma.sql`AND n.read_at IS NOT NULL`}`;
      // Membership and source are checked in the projection. A stale source contributes
      // only the user's own notification placeholder, never its old snapshots or target.
      const rows = z.array(rowSchema).parse(
        await tx.$queryRaw`
        SELECT /*+ MAX_EXECUTION_TIME(1500) */ n.id,n.type,n.title_snapshot AS title,n.body_snapshot AS body,
          n.project_id AS projectId,n.document_type AS documentType,n.document_id AS documentId,c.document_type AS parentType,c.document_id AS parentId,
          n.read_at AS readAt,n.created_at AS createdAt,
          (n.source_deleted_at IS NULL AND EXISTS(
            SELECT 1 FROM project_members pm INNER JOIN projects p ON p.id=pm.project_id AND p.tenant_id=pm.tenant_id
            WHERE pm.tenant_id=n.tenant_id AND pm.project_id=n.project_id AND pm.user_id=n.user_id AND pm.status='active'
          ) AND (
            (n.document_type='requirement' AND EXISTS(SELECT 1 FROM requirements d WHERE d.id=n.document_id AND d.tenant_id=n.tenant_id AND d.project_id=n.project_id)) OR
            (n.document_type='task' AND EXISTS(SELECT 1 FROM tasks d WHERE d.id=n.document_id AND d.tenant_id=n.tenant_id AND d.project_id=n.project_id)) OR
            (n.document_type='defect' AND EXISTS(SELECT 1 FROM defects d WHERE d.id=n.document_id AND d.tenant_id=n.tenant_id AND d.project_id=n.project_id)) OR
            (n.document_type='comment' AND EXISTS(SELECT 1 FROM comments d WHERE d.id=n.document_id AND d.tenant_id=n.tenant_id AND d.project_id=n.project_id AND d.deleted_at IS NULL AND (
              (d.document_type='requirement' AND EXISTS(SELECT 1 FROM requirements parent WHERE parent.id=d.document_id AND parent.tenant_id=d.tenant_id AND parent.project_id=d.project_id)) OR
              (d.document_type='task' AND EXISTS(SELECT 1 FROM tasks parent WHERE parent.id=d.document_id AND parent.tenant_id=d.tenant_id AND parent.project_id=d.project_id)) OR
              (d.document_type='defect' AND EXISTS(SELECT 1 FROM defects parent WHERE parent.id=d.document_id AND parent.tenant_id=d.tenant_id AND parent.project_id=d.project_id))
            )))
          )) AS available
        FROM notifications n LEFT JOIN comments c ON n.document_type='comment' AND c.id=n.document_id AND c.project_id=n.project_id AND c.tenant_id=n.tenant_id WHERE ${filters}
        ${cursor ? Prisma.sql`AND (n.created_at<${cursor.at} OR (n.created_at=${cursor.at} AND n.id<${cursor.id}))` : Prisma.empty}
        ORDER BY n.created_at DESC,n.id DESC LIMIT ${query.limit + 1}`,
      );
      const total =
        !cursor && rows.length <= query.limit
          ? rows.length
          : (countSchema.parse(
              await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(1500) */ COUNT(*) AS count FROM notifications n WHERE ${filters}`,
            )[0]?.count ?? 0);
      const items = rows.slice(0, query.limit),
        last = items.at(-1);
      return {
        items: items.map((row) => ({
          id: row.id,
          type: row.type,
          available: row.available,
          title: row.available ? row.title : null,
          body: row.available ? row.body : null,
          target: row.available
            ? {
                projectId: row.projectId,
                documentType: row.documentType,
                documentId: row.documentId,
                ...(row.parentType && row.parentId
                  ? { parent: { documentType: row.parentType, documentId: row.parentId } }
                  : {}),
              }
            : null,
          readAt: row.readAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
        total,
        pageInfo: {
          nextCursor:
            rows.length > query.limit && last
              ? encodeCursor({ at: last.createdAt, id: last.id }, binding)
              : null,
          hasMore: rows.length > query.limit,
        },
      };
    });
  }

  async unreadCount(actor: Actor, tenantId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, protect: false });
      return {
        count: await tx.notifications.count({
          where: { tenantId, userId: actor.userId, readAt: null },
        }),
      };
    });
  }

  async read(actor: Actor, tenantId: string, id?: string) {
    await this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      if (
        id &&
        !(await tx.notifications.findFirst({
          where: { id, tenantId, userId: actor.userId },
          select: { id: true },
        }))
      )
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      await tx.notifications.updateMany({
        where: { tenantId, userId: actor.userId, readAt: null, ...(id ? { id } : {}) },
        data: { readAt: new Date() },
      });
    });
  }

  private async preferencesIn(tx: Prisma.TransactionClient, actor: Actor, tenantId: string) {
    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { notificationDefaults: true },
    });
    const defaults = z
      .partialRecord(notificationTypeSchema, z.boolean())
      .parse(settings?.notificationDefaults ?? {});
    const saved = await tx.notificationPreferences.findMany({
      where: { tenantId, userId: actor.userId },
    });
    return notificationPreferencesSchema.parse(
      Object.fromEntries(
        notificationTypeSchema.options.map((type) => [
          type,
          saved.find((pref) => pref.type === type)?.enabled ?? defaults[type] ?? true,
        ]),
      ),
    );
  }
  async preferences(actor: Actor, tenantId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, protect: false });
      return this.preferencesIn(tx, actor, tenantId);
    });
  }
  async setPreferences(
    actor: Actor,
    tenantId: string,
    input: z.infer<typeof notificationPreferencesSchema>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const updatedAt = new Date();
      const rows = [...notificationTypeSchema.options]
        .sort()
        .map(
          (type) =>
            Prisma.sql`(${newId()},${tenantId},${actor.userId},${type},${input[type]},${updatedAt})`,
        );
      await tx.$executeRaw`INSERT INTO notification_preferences (id,tenant_id,user_id,type,enabled,updated_at)
        VALUES ${Prisma.join(rows)} AS incoming
        ON DUPLICATE KEY UPDATE enabled=incoming.enabled,updated_at=incoming.updated_at`;
      return input;
    });
  }
}
