import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  SerializeOptions,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AttachmentsService } from './attachments.service.js';
import {
  attachmentListQuerySchema,
  attachmentListSchema,
  attachmentSchema,
  attachmentVersionSchema,
} from './dto/attachments.dto.js';
import { IMAGE_MIMES } from './file-validation.js';

function requestCancellation(request: FastifyRequest, reply?: FastifyReply) {
  const controller = new AbortController();
  request.raw.once('aborted', () => controller.abort());
  reply?.raw.once('close', () => controller.abort());
  return controller.signal;
}

@ApiTags('attachments')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Post('attachments')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'uploadAttachment' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      additionalProperties: false,
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, standardSchema: attachmentSchema })
  @SerializeOptions({ schema: attachmentSchema })
  async upload(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Req() request: FastifyRequest,
  ) {
    if (!request.isMultipart()) throw new BusinessError(400, 'INVALID_MULTIPART');
    const signal = requestCancellation(request);
    // Covers a client stalled before its first multipart boundary as well as file streaming.
    const timer = setTimeout(
      () => request.raw.destroy(new Error('Upload receive timeout')),
      30_000,
    );
    timer.unref();
    try {
      return await this.attachments.upload(actor, tenantId, projectId, request.parts(), signal);
    } finally {
      clearTimeout(timer);
    }
  }

  @Get('attachments')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listAttachments' })
  @ApiResponse({ status: 200, standardSchema: attachmentListSchema })
  @SerializeOptions({ schema: attachmentListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Query({ schema: attachmentListQuerySchema }) query: z.infer<typeof attachmentListQuerySchema>,
  ) {
    return this.attachments.list(actor, tenantId, projectId, query);
  }

  @Get('attachments/:id/content')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'getAttachmentContent' })
  @ApiResponse({
    status: 200,
    description: 'Authorized content stream; never redirects to storage.',
    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
  })
  async content(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.attachments.content(
      actor,
      tenantId,
      projectId,
      id,
      requestCancellation(request, reply),
    );
    reply.header('X-Content-Type-Options', 'nosniff');
    const disposition = IMAGE_MIMES.has(result.mimeType) ? 'inline' : 'attachment';
    return new StreamableFile(result.stream, {
      type: result.mimeType,
      length: result.size,
      disposition: `${disposition}; filename="download"; filename*=UTF-8''${encodeURIComponent(result.originalName).replaceAll("'", '%27')}`,
    });
  }

  @Delete('attachments/:id')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteAttachment' })
  @ApiResponse({ status: 204 })
  delete(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.attachments.delete(actor, tenantId, projectId, id);
  }

  @Delete('attachment-references/:id')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(204)
  @ApiOperation({ operationId: 'unlinkAttachmentReference' })
  @ApiResponse({ status: 204 })
  unlink(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: attachmentVersionSchema }) query: z.infer<typeof attachmentVersionSchema>,
  ) {
    return this.attachments.unlink(actor, tenantId, projectId, id, query.version);
  }
}
