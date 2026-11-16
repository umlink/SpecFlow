import { isProjectManager } from '../access/project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { Actor } from '../identity/actor.js';
import { mentionIds } from './mention-ids.js';
import * as dto from './dto/comments.dto.js';

type Tx = Prisma.TransactionClient;
type SourceType = z.infer<typeof dto.commentSourceSchema>;
const count = z.union([z.number(), z.bigint()]).transform(Number);
const sourceSchema = z.object({
  title: z.string(),
  createdBy: z.string(),
  assigneeId: z.string().nullable(),
});
const commentRowSchema = z.object({
  id: z.string(),
  documentType: dto.commentSourceSchema,
  documentId: z.string(),
  authorId: z.string(),
  bodyMd: z.string(),
  version: count,
  deletedAt: z.date().nullable(),
});
const sourceTable = {
  requirement: Prisma.sql`requirements`,
  task: Prisma.sql`tasks`,
  defect: Prisma.sql`defects`,
};
const commentSelect = {
  id: true,
  projectId: true,
  documentType: true,
  documentId: true,
  bodyMd: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  authorIdRelation: { select: { id: true, displayName: true } },
} satisfies Prisma.CommentsSelect;

@Injectable()
export class CommentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
  ) {}
  private transaction<T>(action: (tx: Tx) => Promise<T>): Promise<T> {
    return dbTransaction(this.db, action);
  }
  private async source(tx: Tx, tenantId: string, projectId: string, type: SourceType, id: string) {
    const [row] = z
      .array(sourceSchema)
      .parse(
        await tx.$queryRaw`SELECT title,created_by AS createdBy,assignee_id AS assigneeId FROM ${sourceTable[type]} WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR SHARE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  private async lockedComment(tx: Tx, tenantId: string, projectId: string, id: string) {
    const [row] = z
      .array(commentRowSchema)
      .parse(
        await tx.$queryRaw`SELECT id,document_type AS documentType,document_id AS documentId,author_id AS authorId,body_md AS bodyMd,version,deleted_at AS deletedAt FROM comments WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  private async hint(tx: Tx, tenantId: string, projectId: string, id: string) {
    const [row] = z
      .array(z.object({ documentType: dto.commentSourceSchema, documentId: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT document_type AS documentType,document_id AS documentId FROM comments WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId}`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  private async validateMentions(
    tx: Tx,
    tenantId: string,
    projectId: string,
    markdown: string,
    declared: readonly string[] | undefined,
  ) {
    const ids = mentionIds(markdown);
    if (
      declared &&
      JSON.stringify([...new Set(declared.map((id) => id.toLowerCase()))].sort()) !==
        JSON.stringify(ids)
    )
      throw new BusinessError(400, 'MENTION_MISMATCH');
    if (!ids.length) return ids;
    const rows = z
      .array(z.object({ id: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT pm.user_id AS id FROM project_members pm INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id INNER JOIN users u ON u.id=pm.user_id WHERE pm.tenant_id=${tenantId} AND pm.project_id=${projectId} AND pm.user_id IN (${Prisma.join(ids)}) AND pm.status='active' AND tm.status='active' AND u.status='active' ORDER BY pm.user_id FOR SHARE`,
      );
    if (rows.length !== ids.length) throw new BusinessError(400, 'INVALID_MENTION');
    return ids;
  }
  private async response(tx: Tx, tenantId: string, projectId: string, id: string) {
    const row = await tx.comments.findFirst({
      where: { id, tenantId, projectId, deletedAt: null },
      select: commentSelect,
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const [mentions, refs] = await Promise.all([
      tx.mentions.findMany({
        where: { tenantId, commentId: id },
        include: { mentionedUserIdRelation: { select: { id: true, displayName: true } } },
        orderBy: { mentionedUserId: 'asc' },
      }),
      tx.attachmentReferences.findMany({
        where: {
          tenantId,
          projectId,
          documentType: 'comment',
          documentId: id,
          referenceType: 'mount',
        },
        select: { attachmentId: true },
        orderBy: { attachmentId: 'asc' },
      }),
    ]);
    return dto.commentResponse.parse({
      id: row.id,
      projectId,
      documentType: row.documentType,
      documentId: row.documentId,
      bodyMd: row.bodyMd,
      author: row.authorIdRelation,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      mentions: mentions.map((m) => m.mentionedUserIdRelation),
      attachments: { mountIds: refs.map((ref) => ref.attachmentId) },
    });
  }

  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof dto.commentsQuery>,
  ) {
    return this.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      await this.source(tx, tenantId, projectId, query.documentType, query.documentId);
      const binding = {
          tenantId,
          projectId,
          type: query.documentType,
          id: query.documentId,
          sort: 'createdAt,id desc',
        },
        position = decodeCursor(query.cursor, binding);
      const where: Prisma.CommentsWhereInput = {
        tenantId,
        projectId,
        documentType: query.documentType,
        documentId: query.documentId,
        deletedAt: null,
      };
      const rows = await tx.comments.findMany({
        where: {
          ...where,
          ...(position
            ? {
                OR: [
                  { createdAt: { lt: position.at } },
                  { createdAt: position.at, id: { lt: position.id } },
                ],
              }
            : {}),
        },
        select: commentSelect,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: query.limit + 1,
      });
      const total = await tx.comments.count({ where }),
        items = rows.slice(0, query.limit),
        ids = items.map((row) => row.id);
      const [mentions, refs] = ids.length
        ? await Promise.all([
            tx.mentions.findMany({
              where: { tenantId, commentId: { in: ids } },
              include: { mentionedUserIdRelation: { select: { id: true, displayName: true } } },
              orderBy: { mentionedUserId: 'asc' },
            }),
            tx.attachmentReferences.findMany({
              where: {
                tenantId,
                projectId,
                documentType: 'comment',
                documentId: { in: ids },
                referenceType: 'mount',
              },
              select: { documentId: true, attachmentId: true },
              orderBy: { attachmentId: 'asc' },
            }),
          ])
        : [[], []];
      const last = items.at(-1);
      return {
        items: items.map((row) => ({
          id: row.id,
          projectId,
          documentType: row.documentType,
          documentId: row.documentId,
          author: row.authorIdRelation,
          bodyMd: row.bodyMd,
          version: row.version,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
          mentions: mentions
            .filter((m) => m.commentId === row.id)
            .map((m) => m.mentionedUserIdRelation),
          attachments: {
            mountIds: refs
              .filter((ref) => ref.documentId === row.id)
              .map((ref) => ref.attachmentId),
          },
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

  async create(
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: z.infer<typeof dto.commentCreate>,
    key: string,
  ) {
    return this.transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const source = await this.source(
        tx,
        tenantId,
        projectId,
        input.documentType,
        input.documentId,
      );
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'comment.create',
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/projects/${projectId}/comments`,
          body: input,
          validateReplay: async (result) => {
            if (
              !(await tx.comments.findFirst({
                where: { id: result.id, tenantId, projectId, deletedAt: null },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        dto.commentResponse,
        async () => {
          return this.createForSource(tx, actor, tenantId, projectId, input, source, scope);
        },
      );
    });
  }

  /** Compose a real comment in an existing authorized business transaction; no nested commit. */
  async createInTransaction(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: z.infer<typeof dto.commentCreate>,
    authorizedScope?: ProjectContext,
  ) {
    const scope =
      authorizedScope?.tenant.id === tenantId &&
      authorizedScope.project.tenantId === tenantId &&
      authorizedScope.project.id === projectId
        ? authorizedScope
        : await this.access.project(actor, tenantId, projectId, { tx, write: true });
    const source = await this.source(tx, tenantId, projectId, input.documentType, input.documentId);
    return this.createForSource(tx, actor, tenantId, projectId, input, source, scope);
  }

  private async createForSource(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: z.infer<typeof dto.commentCreate>,
    source: z.infer<typeof sourceSchema>,
    scope: ProjectContext,
  ) {
    const ids = await this.validateMentions(tx, tenantId, projectId, input.bodyMd, input.mentions);
    if (!input.bodyMd.trim() && !input.attachments.mountIds.length)
      throw new BusinessError(400, 'EMPTY_COMMENT');
    const id = newId();
    await tx.comments.create({
      data: {
        id,
        tenantId,
        projectId,
        documentType: input.documentType,
        documentId: input.documentId,
        authorId: actor.userId,
        bodyMd: input.bodyMd,
      },
    });
    await this.attachments.syncReferences(
      tx,
      actor,
      { tenantId, projectId, documentType: 'comment', documentId: id },
      { mountIds: input.attachments.mountIds, markdown: input.bodyMd },
      scope,
    );
    if (ids.length)
      await tx.mentions.createMany({
        data: ids.map((mentionedUserId) => ({
          id: newId(),
          tenantId,
          commentId: id,
          mentionedUserId,
        })),
      });
    await this.notifications.emit(
      tx,
      {
        eventId: 'comment.created.' + id,
        tenantId,
        projectId,
        type: 'comment',
        documentType: 'comment',
        documentId: id,
        title: source.title,
        actorId: actor.userId,
        recipientIds: [source.createdBy, ...(source.assigneeId ? [source.assigneeId] : [])],
        mentionIds: ids,
      },
      { scope, documentType: 'comment', documentId: id },
    );
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action: 'comment.create',
      objectType: 'comment',
      objectId: id,
      metadata: {
        documentType: input.documentType,
        documentId: input.documentId,
        ...(actor.personalTokenId
          ? {
              source: 'developer_assistant',
              connectionTokenId: actor.personalTokenId,
              checksSource: 'client_reported',
            }
          : {}),
      },
    });
    return this.response(tx, tenantId, projectId, id);
  }
  async patch(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    input: z.infer<typeof dto.commentPatch>,
  ) {
    return this.transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const hint = await this.hint(tx, tenantId, projectId, id),
        source = await this.source(tx, tenantId, projectId, hint.documentType, hint.documentId);
      const row = await this.lockedComment(tx, tenantId, projectId, id);
      if (row.deletedAt) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (row.authorId !== actor.userId) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (row.version !== input.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const body = input.bodyMd ?? row.bodyMd;
      const oldMentions = z
        .array(z.object({ id: z.string() }))
        .parse(
          await tx.$queryRaw`SELECT mentioned_user_id AS id FROM mentions WHERE tenant_id=${tenantId} AND comment_id=${id} FOR SHARE`,
        );
      const ids = await this.validateMentions(tx, tenantId, projectId, body, input.mentions);
      const oldRefs = await tx.attachmentReferences.findMany({
        where: {
          tenantId,
          projectId,
          documentType: 'comment',
          documentId: id,
          referenceType: 'mount',
        },
        select: { attachmentId: true },
      });
      const mounts = input.attachments?.mountIds ?? oldRefs.map((ref) => ref.attachmentId);
      if (!body.trim() && !mounts.length) throw new BusinessError(400, 'EMPTY_COMMENT');
      await this.attachments.syncReferences(
        tx,
        actor,
        { tenantId, projectId, documentType: 'comment', documentId: id },
        { mountIds: mounts, markdown: body },
        scope,
      );
      await tx.comments.update({
        where: { id, version: input.version },
        data: { bodyMd: body, version: { increment: 1 } },
      });
      await tx.mentions.deleteMany({ where: { tenantId, commentId: id } });
      if (ids.length)
        await tx.mentions.createMany({
          data: ids.map((mentionedUserId) => ({
            id: newId(),
            tenantId,
            commentId: id,
            mentionedUserId,
          })),
        });
      const added = ids.filter((userId) => !oldMentions.some((old) => old.id === userId));
      if (added.length)
        await this.notifications.emit(tx, {
          eventId: `comment.edited.${id}.${row.version + 1}`,
          tenantId,
          projectId,
          type: 'mention',
          documentType: 'comment',
          documentId: id,
          title: source.title,
          actorId: actor.userId,
          recipientIds: added,
        });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'comment.edit',
        objectType: 'comment',
        objectId: id,
      });
      return this.response(tx, tenantId, projectId, id);
    });
  }

  private async removeLocked(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
  ) {
    await this.attachments.removeDocumentReferences(tx, actor, {
      tenantId,
      projectId,
      documentType: 'comment',
      documentId: id,
    });
    await tx.mentions.deleteMany({ where: { tenantId, commentId: id } });
    await tx.comments.update({
      where: { id },
      data: { deletedAt: new Date(), deletedBy: actor.userId, version: { increment: 1 } },
    });
    await tx.notifications.updateMany({
      where: { tenantId, projectId, documentType: 'comment', documentId: id },
      data: { sourceDeletedAt: new Date(), titleSnapshot: null, bodySnapshot: null },
    });
  }
  async delete(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    version: number,
    key: string,
  ) {
    await this.transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const hint = await this.hint(tx, tenantId, projectId, id);
      await this.source(tx, tenantId, projectId, hint.documentType, hint.documentId);
      const row = await this.lockedComment(tx, tenantId, projectId, id);
      const manager = isProjectManager(actor, scope);
      if (row.authorId !== actor.userId && !manager)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      await idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'comment.delete',
          key,
          method: 'DELETE',
          path: `/tenants/${tenantId}/projects/${projectId}/comments/${id}`,
          body: { version },
        },
        z.object({ deleted: z.literal(true) }),
        async () => {
          if (row.deletedAt) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (row.version !== version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          await this.removeLocked(tx, actor, tenantId, projectId, id);
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'comment.delete',
            objectType: 'comment',
            objectId: id,
            metadata: { authorId: row.authorId },
          });
          return { deleted: true };
        },
      );
    });
  }

  /** Parent is authorized and locked by the caller, before its physical deletion. */
  async removeForDocument(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    documentType: SourceType,
    documentId: string,
  ): Promise<void> {
    await this.access.project(actor, tenantId, projectId, { tx, write: true });
    await this.source(tx, tenantId, projectId, documentType, documentId);
    // Lock the set without materializing every comment body/id in the application.
    await tx.$executeRaw`UPDATE comments SET id=id WHERE tenant_id=${tenantId} AND project_id=${projectId}
      AND document_type=${documentType} AND document_id=${documentId} AND deleted_at IS NULL ORDER BY id`;
    await this.attachments.removeCommentDocumentReferences(
      tx,
      actor,
      tenantId,
      projectId,
      documentType,
      documentId,
    );
    await tx.$executeRaw`DELETE m FROM mentions m JOIN comments c ON c.id=m.comment_id AND c.tenant_id=m.tenant_id
      WHERE c.tenant_id=${tenantId} AND c.project_id=${projectId} AND c.document_type=${documentType}
      AND c.document_id=${documentId} AND c.deleted_at IS NULL`;
    await tx.$executeRaw`UPDATE notifications n JOIN comments c ON c.id=n.document_id AND c.tenant_id=n.tenant_id AND c.project_id=n.project_id
      SET n.source_deleted_at=UTC_TIMESTAMP(3),n.title_snapshot=NULL,n.body_snapshot=NULL
      WHERE n.tenant_id=${tenantId} AND n.project_id=${projectId} AND n.document_type='comment'
      AND c.document_type=${documentType} AND c.document_id=${documentId} AND c.deleted_at IS NULL`;
    await tx.$executeRaw`UPDATE comments SET deleted_at=UTC_TIMESTAMP(3),deleted_by=${actor.userId},version=version+1,updated_at=UTC_TIMESTAMP(3)
      WHERE tenant_id=${tenantId} AND project_id=${projectId} AND document_type=${documentType} AND document_id=${documentId} AND deleted_at IS NULL`;
  }
}
