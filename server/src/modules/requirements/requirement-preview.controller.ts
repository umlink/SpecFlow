import { ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Public } from '../identity/public.js';
import type { Actor } from '../identity/actor.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { RequirementResourcesService } from './requirement-resources.service.js';

const ticketBody = z.strictObject({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
@ApiTags('requirement-resources')
@Controller('requirement-preview')
export class RequirementPreviewController {
  constructor(
    private readonly resources: RequirementResourcesService,
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  @Public()
  @Post('render')
  @ApiRawEndpoint({
    operationId: 'renderRequirementPrototype',
    status: 200,
    response: { content: { 'text/html': { schema: { type: 'string' } } } },
  })
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['ticket'],
      additionalProperties: false,
      properties: { ticket: { type: 'string', minLength: 43, maxLength: 43 } },
    },
  })
  async render(
    @Body({ schema: ticketBody }) body: z.infer<typeof ticketBody>,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const origin = this.config.get<string>('REQUIREMENT_PREVIEW_ORIGIN');
    const appOrigin = new URL(this.config.get<string>('APP_ORIGIN') ?? 'http://127.0.0.1:5173')
      .origin;
    // The server is private behind the proxy. Only the configured preview host may render,
    // and it may be the app host itself when same-origin preview is configured.
    if (
      !origin ||
      request.headers.host?.toLowerCase().replace(/:443$/, '') !== new URL(origin).host ||
      request.headers.origin !== appOrigin
    )
      throw new BusinessError(403, 'FORBIDDEN');
    const tokenHash = createHash('sha256').update(body.ticket).digest('hex');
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
      const used = await tx.requirementPreviewTickets.updateMany({
        where: { id: row.id, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (used.count !== 1) throw new BusinessError(403, 'PREVIEW_TICKET_INVALID');
      return { row, actor };
    });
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
    reply.removeHeader('x-frame-options');
    reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer');
    reply.header(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'unsafe-inline' https: http:; style-src 'unsafe-inline' https: http:; img-src data: blob: https: http:; font-src data: https: http:; media-src https: http:; connect-src https: http:; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${appOrigin}; sandbox allow-scripts`,
    );
    reply.header(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    );
    return reply.code(200).send(text.markdown);
  }
}
