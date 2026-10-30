import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  SerializeOptions,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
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
  @ApiOperation({ operationId: 'listRequirementResources' })
  @ApiResponse({ status: 200, standardSchema: dto.resourceTree })
  @SerializeOptions({ schema: dto.resourceTree })
  async listRequirementResources(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Query({ schema: dto.resourceQuery }) query: z.infer<typeof dto.resourceQuery>,
  ) {
    return this.resources.list(actor, { tenantId, projectId, requirementId }, query.category);
  }
  @Post('resources')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'createRequirementResource' })
  @ApiResponse({ status: 201, standardSchema: dto.resourceMutation })
  @SerializeOptions({ schema: dto.resourceMutation })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } })
  async createRequirementResource(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Body({ schema: dto.resourceCreate }) body: z.infer<typeof dto.resourceCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.resources.create(actor, { tenantId, projectId, requirementId }, body, key);
  }
  @Patch('resources/:id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'updateRequirementResource' })
  @ApiResponse({ status: 200, standardSchema: dto.resourceMutation })
  @SerializeOptions({ schema: dto.resourceMutation })
  async updateRequirementResource(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.resourcePatch }) body: z.infer<typeof dto.resourcePatch>,
  ) {
    return this.resources.patch(actor, { tenantId, projectId, requirementId }, id, body);
  }
  @Post('resources/:id/replace')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'replaceRequirementResource' })
  @ApiResponse({ status: 201, standardSchema: dto.resourceMutation })
  @SerializeOptions({ schema: dto.resourceMutation })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } })
  async replaceRequirementResource(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.resourceReplace }) body: z.infer<typeof dto.resourceReplace>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.resources.replace(actor, { tenantId, projectId, requirementId }, id, body, key);
  }
  @Delete('resources/:id')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'deleteRequirementResource' })
  @HttpCode(204)
  @ApiResponse({ status: 204 })
  async deleteRequirementResource(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: dto.resourceDelete }) body: z.infer<typeof dto.resourceDelete>,
  ) {
    await this.resources.delete(actor, { tenantId, projectId, requirementId }, id, body);
  }
  @Get('resources/:id/markdown')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'getRequirementResourceMarkdown' })
  @ApiResponse({ status: 200, standardSchema: dto.resourceMarkdown })
  @SerializeOptions({ schema: dto.resourceMarkdown })
  async getRequirementResourceMarkdown(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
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
  @ApiOperation({ operationId: 'createRequirementPreviewTicket' })
  @ApiResponse({ status: 201, standardSchema: dto.previewTicket })
  @SerializeOptions({ schema: dto.previewTicket })
  async createRequirementPreviewTicket(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.previewInput }) body: z.infer<typeof dto.previewInput>,
  ) {
    return this.resources.ticket(
      actor,
      { tenantId, projectId, requirementId },
      id,
      body.contentRevision,
    );
  }
  @Post('resource-uploads')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiOperation({ operationId: 'uploadRequirementResource' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiResponse({ status: 201, standardSchema: attachmentSchema })
  @SerializeOptions({ schema: attachmentSchema })
  async upload(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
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
  @ApiOperation({ operationId: 'downloadRequirementResource' })
  @ApiResponse({
    status: 200,
    content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
  })
  async download(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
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
