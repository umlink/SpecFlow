import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import {
  requirementScopeParams,
  requirementItemParams,
} from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { attachmentSchema } from '../attachments/dto/attachments.dto.js';
import { RequirementResourcesService } from './requirement-resources.service.js';
import * as dto from './dto/requirement-resources.dto.js';

@ApiBearerAuth()
@ApiTags('requirement-resources')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements/:requirementId')
export class RequirementResourcesController {
  constructor(
    private readonly resources: RequirementResourcesService,
    private readonly attachments: AttachmentsService,
  ) {}
  @Get('resources')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({ operationId: 'listRequirementResources', status: 200, response: dto.resourceTree })
  async listRequirementResources(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId, projectId, requirementId }: z.infer<typeof requirementScopeParams>,
    @Query({ schema: dto.resourceQuery }) query: z.infer<typeof dto.resourceQuery>,
  ) {
    return this.resources.list(actor, { tenantId, projectId, requirementId }, query.category);
  }
  @Post('resources')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'createRequirementResource',
    status: 200,
    response: dto.resourceMutation,
  })
  @ApiIdempotencyHeader()
  async createRequirementResource(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId, projectId, requirementId }: z.infer<typeof requirementScopeParams>,
    @Body({ schema: dto.resourceCreate }) body: z.infer<typeof dto.resourceCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.resources.create(actor, { tenantId, projectId, requirementId }, body, key);
  }
  @Patch('resources/:id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'updateRequirementResource',
    status: 200,
    response: dto.resourceMutation,
  })
  async updateRequirementResource(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
    @Body({ schema: dto.resourcePatch }) body: z.infer<typeof dto.resourcePatch>,
  ) {
    return this.resources.patch(actor, { tenantId, projectId, requirementId }, id, body);
  }
  @Post('resources/:id/replace')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'replaceRequirementResource',
    status: 200,
    response: dto.resourceMutation,
  })
  @ApiIdempotencyHeader()
  async replaceRequirementResource(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
    @Body({ schema: dto.resourceReplace }) body: z.infer<typeof dto.resourceReplace>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.resources.replace(actor, { tenantId, projectId, requirementId }, id, body, key);
  }
  @Delete('resources/:id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({ operationId: 'deleteRequirementResource', status: 204 })
  async deleteRequirementResource(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
    @Query({ schema: dto.resourceDelete }) body: z.infer<typeof dto.resourceDelete>,
  ) {
    await this.resources.delete(actor, { tenantId, projectId, requirementId }, id, body);
  }
  @Get('resources/:id/markdown')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'getRequirementResourceMarkdown',
    status: 200,
    response: dto.resourceMarkdown,
  })
  async getRequirementResourceMarkdown(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
  ) {
    return this.resources.text(
      actor,
      { tenantId, projectId, requirementId },
      id,
      'prd',
      AbortSignal.timeout(30000),
    );
  }
  @Post('resources/:id/preview-tickets')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'createRequirementPreviewTicket',
    status: 200,
    response: dto.previewTicket,
  })
  async createRequirementPreviewTicket(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
    @Body({ schema: dto.previewInput }) body: z.infer<typeof dto.previewInput>,
  ) {
    return this.resources.ticket(
      actor,
      { tenantId, projectId, requirementId },
      id,
      body.contentRevision,
      body.entryPath,
    );
  }
  @Post('resource-uploads')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'uploadRequirementResource',
    status: 200,
    response: attachmentSchema,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async upload(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId, projectId, requirementId }: z.infer<typeof requirementScopeParams>,
    @Query({ schema: dto.resourceQuery }) query: z.infer<typeof dto.resourceQuery>,
    @Req() request: FastifyRequest,
  ) {
    if (!request.isMultipart()) throw new BusinessError(400, 'INVALID_MULTIPART');
    const cancel = new AbortController();
    request.raw.once('aborted', () => cancel.abort());
    const timer = setTimeout(() => request.raw.destroy(new Error('Upload receive timeout')), 30000);
    timer.unref();
    try {
      return await this.attachments.upload(
        actor,
        tenantId,
        projectId,
        request.parts(),
        cancel.signal,
        { requirementId, category: query.category },
      );
    } finally {
      clearTimeout(timer);
    }
  }
  @Get('resources/:id/download')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiRawEndpoint({
    operationId: 'downloadRequirementResource',
    status: 200,
    response: {
      content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
    },
  })
  async download(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementItemParams })
    { tenantId, projectId, requirementId, id }: z.infer<typeof requirementItemParams>,
  ) {
    const file = await this.resources.file(
      actor,
      { tenantId, projectId, requirementId },
      id,
      AbortSignal.timeout(30000),
    );
    return new StreamableFile(file.stream, {
      type: file.mimeType,
      length: file.size,
      disposition: `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.originalName).replaceAll("'", '%27')}`,
    });
  }
}
