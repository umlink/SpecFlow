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
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { RequirementAnalysisService } from './requirement-analysis.service.js';
import * as dto from './dto/requirement-analysis.dto.js';
@ApiBearerAuth()
@ApiTags('requirement-analysis')
@ApiErrors()
@Controller(
  'tenants/:tenantId/projects/:projectId/requirements/:requirementId/analysis-conversations',
)
export class RequirementAnalysisController {
  constructor(private readonly analysis: RequirementAnalysisService) {}
  @Get('')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listRequirementAnalysisConversations' })
  @ApiResponse({ status: 200, standardSchema: dto.analysisConversationList })
  @SerializeOptions({ schema: dto.analysisConversationList })
  async listRequirementAnalysisConversations(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Query({ schema: dto.analysisQuery }) query: z.infer<typeof dto.analysisQuery>,
  ) {
    return this.analysis.list(actor, { tenantId, projectId, requirementId }, query);
  }
  @Post('')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'createRequirementAnalysisConversation' })
  @ApiResponse({ status: 201, standardSchema: dto.analysisConversation })
  @SerializeOptions({ schema: dto.analysisConversation })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } })
  async createRequirementAnalysisConversation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Body({ schema: dto.analysisCreate }) body: z.infer<typeof dto.analysisCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.create(actor, { tenantId, projectId, requirementId }, body, key);
  }
  @Get(':cid/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listRequirementAnalysisMessages' })
  @ApiResponse({ status: 200, standardSchema: dto.analysisMessageList })
  @SerializeOptions({ schema: dto.analysisMessageList })
  async listRequirementAnalysisMessages(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Query({ schema: dto.analysisQuery }) query: z.infer<typeof dto.analysisQuery>,
  ) {
    return this.analysis.messages(actor, { tenantId, projectId, requirementId }, cid, query);
  }
  @Post(':cid/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'sendRequirementAnalysisMessage' })
  @ApiResponse({ status: 201, standardSchema: dto.analysisRequest })
  @SerializeOptions({ schema: dto.analysisRequest })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } })
  async sendRequirementAnalysisMessage(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Body({ schema: dto.analysisInput }) body: z.infer<typeof dto.analysisInput>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.send(actor, { tenantId, projectId, requirementId }, cid, body, key);
  }
  @Post(':cid/messages/stream')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiOperation({
    operationId: 'streamRequirementAnalysisMessage',
    description:
      'SSE data frames follow analysisStreamEvent; previews are provisional until completed.',
  })
  @ApiResponse({
    status: 200,
    description: 'Schema describes the JSON data of each SSE frame, not a JSON response body.',
    content: {
      'text/event-stream': {
        // This DTO emits only schema objects in Zod's OpenAPI target. Its broader
        // JSON Schema type also permits booleans, absent from Swagger's type.
        schema: z.toJSONSchema(dto.analysisStreamEvent, { target: 'openapi-3.0' }) as SchemaObject,
      },
    },
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, schema: { type: 'string' } })
  async streamRequirementAnalysisMessage(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Body({ schema: dto.analysisInput }) body: z.infer<typeof dto.analysisInput>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.stream(actor, { tenantId, projectId, requirementId }, cid, body, key);
  }
  @Get(':cid/requests/:rid')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'getRequirementAnalysisRequest' })
  @ApiResponse({ status: 200, standardSchema: dto.analysisRequest })
  @SerializeOptions({ schema: dto.analysisRequest })
  async getRequirementAnalysisRequest(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Param('rid', new ParseUUIDPipe({ version: '7' })) rid: string,
  ) {
    return this.analysis.request(actor, { tenantId, projectId, requirementId }, cid, rid);
  }
  @Post(':cid/requests/:rid/cancel')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'cancelRequirementAnalysisRequest' })
  @ApiResponse({ status: 201, standardSchema: dto.analysisRequest })
  @SerializeOptions({ schema: dto.analysisRequest })
  async cancelRequirementAnalysisRequest(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Param('rid', new ParseUUIDPipe({ version: '7' })) rid: string,
  ) {
    return this.analysis.cancel(actor, { tenantId, projectId, requirementId }, cid, rid);
  }
  @Delete(':cid')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'deleteRequirementAnalysisConversation' })
  @HttpCode(204)
  @ApiResponse({ status: 204 })
  async deleteRequirementAnalysisConversation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('requirementId', new ParseUUIDPipe({ version: '7' })) requirementId: string,
    @Param('cid', new ParseUUIDPipe({ version: '7' })) cid: string,
    @Query({ schema: dto.analysisDelete }) query: z.infer<typeof dto.analysisDelete>,
  ) {
    await this.analysis.delete(actor, { tenantId, projectId, requirementId }, cid, query.version);
  }
}
