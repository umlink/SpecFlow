import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';
import {
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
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
  @ApiEndpoint({ operationId: 'uploadAttachment', status: 201, response: attachmentSchema })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      additionalProperties: false,
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async upload(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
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
  @ApiEndpoint({ operationId: 'listAttachments', status: 200, response: attachmentListSchema })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: attachmentListQuerySchema }) query: z.infer<typeof attachmentListQuerySchema>,
  ) {
    return this.attachments.list(actor, tenantId, projectId, query);
  }

  @Get('attachments/:id/content')
  @Header('Cache-Control', 'private, no-store')
  @ApiRawEndpoint({
    operationId: 'getAttachmentContent',
    status: 200,
    response: {
      description: 'Authorized content stream; never redirects to storage.',
      content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
    },
  })
  async content(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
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
  @ApiEndpoint({ operationId: 'deleteAttachment', status: 204 })
  delete(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
  ) {
    return this.attachments.delete(actor, tenantId, projectId, id);
  }

  @Delete('attachment-references/:id')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'unlinkAttachmentReference', status: 204 })
  unlink(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: attachmentVersionSchema }) query: z.infer<typeof attachmentVersionSchema>,
  ) {
    return this.attachments.unlink(actor, tenantId, projectId, id, query.version);
  }
}
