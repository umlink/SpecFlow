import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { prototypeBundleSchema } from '../attachments/prototype-bundle.js';
import type { Actor } from '../identity/actor.js';
import { RequirementResourcesService } from './requirement-resources.service.js';

const PREVIEW_SESSION_LIFETIME = 15 * 60 * 1000;
@Injectable()
export class RequirementPreviewService {
  constructor(
    private readonly resources: RequirementResourcesService,
    private readonly db: PrismaService,
    private readonly attachments: AttachmentsService,
  ) {}
  async consume(ticketValue: string, entryPathInput?: string) {
    const tokenHash = createHash('sha256').update(ticketValue).digest('hex');
    const previewSecret = randomBytes(32).toString('base64url');
    const ticket = await this.db.$transaction(async (tx) => {
      const row = await tx.requirementPreviewTickets.findUnique({ where: { tokenHash } });
      if (!row || row.consumedAt || row.expiresAt <= new Date())
        throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
      const actor: Actor = {
        userId: row.actorId,
        sessionId: row.sessionId,
        tokenVersion: row.tokenVersion,
        tenantId: row.tenantId,
        platformRole: 'none',
      };
      await this.resources.parent(tx, actor, {
        tenantId: row.tenantId,
        projectId: row.projectId,
        requirementId: row.requirementId,
      });
      const node = await this.resources.node(
        tx,
        { tenantId: row.tenantId, projectId: row.projectId, requirementId: row.requirementId },
        row.resourceId,
      );
      if (node.contentRevision !== row.contentRevision)
        throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
      const file = await tx.attachments.findUniqueOrThrow({
        where: { id: node.attachmentId ?? '' },
      });
      const bundle = file.prototypeBundle
        ? prototypeBundleSchema.parse(file.prototypeBundle)
        : null;
      const entryPath = entryPathInput ?? bundle?.defaultEntry;
      if (
        bundle &&
        (!entryPath ||
          !bundle.files.some((f) => f.path === entryPath && f.mimeType === 'text/html'))
      )
        throw new BusinessError(400, 'FIELD_VALIDATION', '请选择 ZIP 包内的 HTML 入口。');
      if (!bundle && entryPathInput) throw new BusinessError(400, 'FIELD_VALIDATION');
      const used = await tx.requirementPreviewTickets.updateMany({
        where: { id: row.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: {
          consumedAt: new Date(),
          ...(bundle
            ? {
                previewTokenHash: createHash('sha256').update(previewSecret).digest('hex'),
                expiresAt: new Date(Date.now() + PREVIEW_SESSION_LIFETIME),
              }
            : {}),
        },
      });
      if (used.count !== 1) throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
      return { row, actor, entryPath, bundle };
    });
    if (ticket.bundle && ticket.entryPath) {
      const path = ticket.entryPath.split('/').map(encodeURIComponent).join('/');
      return { location: `/api/requirement-preview/s/${previewSecret}/${path}`, html: null };
    }
    const text = await this.resources.text(
      ticket.actor,
      {
        tenantId: ticket.row.tenantId,
        projectId: ticket.row.projectId,
        requirementId: ticket.row.requirementId,
      },
      ticket.row.resourceId,
      'prototype',
      AbortSignal.timeout(30000),
    );
    if (text.contentRevision !== ticket.row.contentRevision)
      throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
    return { location: null, html: text.markdown };
  }
  async asset(session: string, path: string, signal: AbortSignal) {
    const tokenHash = createHash('sha256').update(session).digest('hex');
    const authorize = () =>
      this.db.$transaction(async (tx) => {
        const row = await tx.requirementPreviewTickets.findUnique({
          where: { previewTokenHash: tokenHash },
        });
        if (!row || !row.consumedAt || row.expiresAt <= new Date())
          throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
        const actor: Actor = {
          userId: row.actorId,
          sessionId: row.sessionId,
          tokenVersion: row.tokenVersion,
          tenantId: row.tenantId,
          platformRole: 'none',
        };
        const scope = {
          tenantId: row.tenantId,
          projectId: row.projectId,
          requirementId: row.requirementId,
        };
        await this.resources.parent(tx, actor, scope);
        const node = await this.resources.node(tx, scope, row.resourceId);
        if (node.contentRevision !== row.contentRevision || !node.attachmentId)
          throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
        return { actor, scope, attachmentId: node.attachmentId };
      });
    const { actor, scope, attachmentId } = await authorize();
    const file = await this.attachments.prototypeAsset(
      actor,
      scope.tenantId,
      scope.projectId,
      attachmentId,
      path,
      signal,
    );
    try {
      await authorize();
    } catch (error) {
      file.stream.destroy();
      throw error;
    }
    return file;
  }
}
