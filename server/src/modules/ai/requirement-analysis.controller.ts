import { RequirementAssistantDraftsService } from './requirement-assistant-drafts.service.js';
import * as draftDto from './dto/requirement-assistant-drafts.dto.js';
import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { requirementScopeParams, uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { RequirementAnalysisService } from './requirement-analysis.service.js';
import * as dto from './dto/requirement-analysis.dto.js';
const conversationParams = requirementScopeParams.extend({ cid: uuidV7PathSchema });
const conversationRequestParams = requirementScopeParams.extend({
  cid: uuidV7PathSchema,
  rid: uuidV7PathSchema,
});
@ApiBearerAuth()
@ApiTags('requirement-analysis')
@ApiErrors()
@Controller(
  'tenants/:tenantId/projects/:projectId/requirements/:requirementId/analysis-conversations',
)
export class RequirementAnalysisController {
  constructor(
    private readonly analysis: RequirementAnalysisService,
    private readonly drafts: RequirementAssistantDraftsService,
  ) {}
  @Get('')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'listRequirementAnalysisConversations',
    status: 200,
    response: dto.analysisConversationList,
  })
  async listRequirementAnalysisConversations(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId, projectId, requirementId }: z.infer<typeof requirementScopeParams>,
    @Query({ schema: dto.analysisQuery }) query: z.infer<typeof dto.analysisQuery>,
  ) {
    return this.analysis.list(actor, { tenantId, projectId, requirementId }, query);
  }
  @Post('')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'createRequirementAnalysisConversation',
    status: 200,
    response: dto.analysisConversation,
  })
  @ApiIdempotencyHeader()
  async createRequirementAnalysisConversation(
    @CurrentActor() actor: Actor,
    @Param({ schema: requirementScopeParams })
    { tenantId, projectId, requirementId }: z.infer<typeof requirementScopeParams>,
    @Body({ schema: dto.analysisCreate }) body: z.infer<typeof dto.analysisCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.create(actor, { tenantId, projectId, requirementId }, body, key);
  }
  @Get(':cid/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'listRequirementAnalysisMessages',
    status: 200,
    response: dto.analysisMessageList,
  })
  async listRequirementAnalysisMessages(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams })
    { tenantId, projectId, requirementId, cid }: z.infer<typeof conversationParams>,
    @Query({ schema: dto.analysisQuery }) query: z.infer<typeof dto.analysisQuery>,
  ) {
    return this.analysis.messages(actor, { tenantId, projectId, requirementId }, cid, query);
  }
  @Post(':cid/messages')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'sendRequirementAnalysisMessage',
    status: 200,
    response: dto.analysisRequest,
  })
  @ApiIdempotencyHeader()
  async sendRequirementAnalysisMessage(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams })
    { tenantId, projectId, requirementId, cid }: z.infer<typeof conversationParams>,
    @Body({ schema: dto.analysisInput }) body: z.infer<typeof dto.analysisInput>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.send(actor, { tenantId, projectId, requirementId }, cid, body, key);
  }
  @Post(':cid/messages/stream')
  @Header('Cache-Control', 'private, no-store, no-transform')
  @Header('X-Accel-Buffering', 'no')
  @ApiRawEndpoint({
    operationId: 'streamRequirementAnalysisMessage',
    description:
      'SSE data frames follow analysisStreamEvent; previews are provisional until completed.',
    status: 200,
    response: {
      description: 'Schema describes the JSON data of each SSE frame, not a JSON response body.',
      content: {
        'text/event-stream': {
          // This DTO emits only schema objects in Zod's OpenAPI target. Its broader
          // JSON Schema type also permits booleans, absent from Swagger's type.
          schema: z.toJSONSchema(dto.analysisStreamEvent, {
            target: 'openapi-3.0',
          }) as SchemaObject,
        },
      },
    },
  })
  @ApiIdempotencyHeader()
  async streamRequirementAnalysisMessage(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams })
    { tenantId, projectId, requirementId, cid }: z.infer<typeof conversationParams>,
    @Body({ schema: dto.analysisInput }) body: z.infer<typeof dto.analysisInput>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.analysis.stream(actor, { tenantId, projectId, requirementId }, cid, body, key);
  }
  @Get(':cid/requests')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getRequirementAssistantRequestByKey',
    status: 200,
    response: dto.analysisRequest,
  })
  async requestByKey(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams }) params: z.infer<typeof conversationParams>,
    @Query({ schema: z.object({ key: z.string().min(1).max(64) }) }) query: { key: string },
  ) {
    const { cid, ...scope } = params;
    return this.analysis.requestByKey(actor, scope, cid, query.key);
  }
  @Get(':cid/draft-set')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getRequirementAssistantDrafts',
    status: 200,
    response: draftDto.assistantDraftResponse,
  })
  async getDrafts(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams }) params: z.infer<typeof conversationParams>,
  ) {
    const { cid, ...scope } = params;
    return this.drafts.get(actor, scope, cid);
  }
  @Patch(':cid/draft-set')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'saveRequirementAssistantDrafts',
    status: 200,
    response: draftDto.assistantDraftResponse,
  })
  async saveDrafts(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams }) params: z.infer<typeof conversationParams>,
    @Body({ schema: draftDto.assistantDraftSave })
    body: z.infer<typeof draftDto.assistantDraftSave>,
  ) {
    const { cid, ...scope } = params;
    return this.drafts.save(actor, scope, cid, body);
  }
  @Post(':cid/draft-set/confirm')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'confirmRequirementAssistantDrafts',
    status: 200,
    response: draftDto.assistantConfirmResponse,
  })
  @ApiIdempotencyHeader()
  async confirmDrafts(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams }) params: z.infer<typeof conversationParams>,
    @Body({ schema: draftDto.assistantDraftConfirm })
    body: z.infer<typeof draftDto.assistantDraftConfirm>,
    @Headers('idempotency-key') key: string,
  ) {
    const { cid, ...scope } = params;
    return this.drafts.confirm(actor, scope, cid, body, key);
  }
  @Get(':cid/requests/:rid')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'getRequirementAnalysisRequest',
    status: 200,
    response: dto.analysisRequest,
  })
  async getRequirementAnalysisRequest(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationRequestParams })
    { tenantId, projectId, requirementId, cid, rid }: z.infer<typeof conversationRequestParams>,
  ) {
    return this.analysis.request(actor, { tenantId, projectId, requirementId }, cid, rid);
  }
  @Post(':cid/requests/:rid/cancel')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'cancelRequirementAnalysisRequest',
    status: 200,
    response: dto.analysisRequest,
  })
  async cancelRequirementAnalysisRequest(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationRequestParams })
    { tenantId, projectId, requirementId, cid, rid }: z.infer<typeof conversationRequestParams>,
  ) {
    return this.analysis.cancel(actor, { tenantId, projectId, requirementId }, cid, rid);
  }
  @Delete(':cid')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'deleteRequirementAnalysisConversation', status: 204 })
  async deleteRequirementAnalysisConversation(
    @CurrentActor() actor: Actor,
    @Param({ schema: conversationParams })
    { tenantId, projectId, requirementId, cid }: z.infer<typeof conversationParams>,
    @Query({ schema: dto.analysisDelete }) query: z.infer<typeof dto.analysisDelete>,
  ) {
    await this.analysis.delete(actor, { tenantId, projectId, requirementId }, cid, query.version);
  }
}
