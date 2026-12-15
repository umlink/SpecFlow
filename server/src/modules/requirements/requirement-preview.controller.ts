import { RequirementPreviewService } from './requirement-preview.service.js';
import { ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { Body, Controller, Get, Param, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBody, ApiConsumes, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { prototypePath } from '../attachments/prototype-bundle.js';
import { z } from 'zod';
import { Public } from '../identity/public.js';
import { BusinessError } from '../../common/errors/business-error.js';

const previewToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const ticketBody = z.strictObject({ ticket: previewToken, entryPath: prototypePath.optional() });
@ApiTags('requirement-resources')
@Controller('requirement-preview')
export class RequirementPreviewController {
  constructor(
    private readonly preview: RequirementPreviewService,
    private readonly config: ConfigService,
  ) {}
  @Public()
  @Post('render')
  @ApiRawEndpoint({
    operationId: 'renderRequirementPrototype',
    status: 200,
    response: { content: { 'text/html': { schema: { type: 'string' } } } },
  })
  @ApiResponse({
    status: 303,
    description: 'Archive preview redirects to a short-lived, version-bound static entry.',
  })
  @ApiConsumes('application/x-www-form-urlencoded')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['ticket'],
      additionalProperties: false,
      properties: {
        ticket: { type: 'string', minLength: 43, maxLength: 43 },
        entryPath: { type: 'string', maxLength: 400 },
      },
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
    const result = await this.preview.consume(body.ticket, body.entryPath);
    if (result.location)
      return reply
        .code(303)
        .header('Cache-Control', 'private, no-store')
        .header('Referrer-Policy', 'no-referrer')
        .header('Location', result.location)
        .send();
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
    return reply.code(200).send(result.html);
  }
  @Public()
  @Get('s/:session/*')
  @ApiRawEndpoint({
    operationId: 'readRequirementPrototypeAsset',
    status: 200,
    response: {
      content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
    },
  })
  async asset(
    @Param({ schema: z.object({ session: previewToken, '*': prototypePath }) })
    params: { session: string; '*': string },
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const origin = this.config.get<string>('REQUIREMENT_PREVIEW_ORIGIN');
    if (
      !origin ||
      request.headers.host?.toLowerCase().replace(/:443$/, '') !== new URL(origin).host
    )
      throw new BusinessError(403, 'FORBIDDEN');
    const cancel = new AbortController();
    request.raw.once('aborted', () => cancel.abort());
    const file = await this.preview.asset(
      params.session,
      params['*'],
      AbortSignal.any([cancel.signal, AbortSignal.timeout(30000)]),
    );
    const assetRoot = `${new URL(origin).origin}/api/requirement-preview/s/${params.session}/`;
    const appOrigin = new URL(this.config.get<string>('APP_ORIGIN') ?? 'http://127.0.0.1:5173')
      .origin;
    reply.removeHeader('x-frame-options');
    const contentType =
      file.mimeType.startsWith('text/') ||
      ['application/json', 'image/svg+xml'].includes(file.mimeType)
        ? file.mimeType + '; charset=utf-8'
        : file.mimeType;
    reply
      .header('Content-Type', contentType)
      .header('Content-Length', file.size)
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Referrer-Policy', 'no-referrer')
      .header('Access-Control-Allow-Origin', '*')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
      .header(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'unsafe-inline' ${assetRoot}; style-src 'unsafe-inline' ${assetRoot}; img-src data: blob: ${assetRoot}; font-src data: ${assetRoot}; media-src ${assetRoot}; connect-src ${assetRoot}; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${appOrigin}; sandbox allow-scripts`,
      );
    return reply.code(200).send(file.stream);
  }
}
