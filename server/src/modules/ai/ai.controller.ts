import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidV7PathSchema, tenantScopeParams } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AiService } from './ai.service.js';
import { AiSettingsService } from './ai-settings.service.js';
import {
  availabilityResponseSchema,
  connectionTestSchema,
  connectionTestResponseSchema,
  deleteQuerySchema,
  featurePatchSchema,
  featureResponseSchema,
  featureSchema,
  previewSchema,
  previewResponseSchema,
  providerCreateSchema,
  providerListSchema,
  providerListQuerySchema,
  providerPatchSchema,
  providerResponseSchema,
  settingsPatchSchema,
  settingsResponseSchema,
  templateResponseSchema,
  usageQuerySchema,
  usageResponseSchema,
} from './dto/ai.dto.js';
const providerParams = tenantScopeParams.extend({ providerId: uuidV7PathSchema });
const featureParams = tenantScopeParams.extend({ feature: featureSchema });

@ApiTags('ai-settings')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/ai')
export class AiController {
  constructor(
    private readonly settings: AiSettingsService,
    private readonly ai: AiService,
  ) {}

  @Get('availability')
  @ApiEndpoint({
    operationId: 'getAiAvailability',
    status: 200,
    response: availabilityResponseSchema,
  })
  availability(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
  ) {
    return this.settings.availability(actor, tid);
  }

  @Get('settings')
  @ApiEndpoint({ operationId: 'getAiSettings', status: 200, response: settingsResponseSchema })
  getSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
  ) {
    return this.settings.getSettings(actor, tid);
  }

  @Patch('settings')
  @ApiEndpoint({ operationId: 'updateAiSettings', status: 200, response: settingsResponseSchema })
  patchSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Body({ schema: settingsPatchSchema }) body: z.infer<typeof settingsPatchSchema>,
  ) {
    return this.settings.patchSettings(actor, tid, body);
  }

  @Get('providers')
  @ApiEndpoint({ operationId: 'listAiProviders', status: 200, response: providerListSchema })
  providers(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: providerListQuerySchema }) query: z.infer<typeof providerListQuerySchema>,
  ) {
    return this.settings.providers(actor, tid, query);
  }

  @Post('providers')
  @ApiEndpoint({ operationId: 'createAiProvider', status: 201, response: providerResponseSchema })
  @ApiIdempotencyHeader()
  createProvider(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Body({ schema: providerCreateSchema }) body: z.infer<typeof providerCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.settings.createProvider(actor, tid, body, key);
  }

  @Patch('providers/:providerId')
  @ApiEndpoint({ operationId: 'updateAiProvider', status: 200, response: providerResponseSchema })
  patchProvider(
    @CurrentActor() actor: Actor,
    @Param({ schema: providerParams })
    { tenantId: tid, providerId }: z.infer<typeof providerParams>,
    @Body({ schema: providerPatchSchema }) body: z.infer<typeof providerPatchSchema>,
  ) {
    return this.settings.patchProvider(actor, tid, providerId, body);
  }

  @Delete('providers/:providerId')
  @ApiEndpoint({
    operationId: 'deleteAiProvider',
    status: 204,
    responseDescription: 'Provider deleted.',
  })
  @ApiIdempotencyHeader()
  deleteProvider(
    @CurrentActor() actor: Actor,
    @Param({ schema: providerParams })
    { tenantId: tid, providerId }: z.infer<typeof providerParams>,
    @Query({ schema: deleteQuerySchema }) query: z.infer<typeof deleteQuerySchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.settings.deleteProvider(actor, tid, providerId, query.version, key);
  }

  @Post('connection-tests')
  @ApiEndpoint({
    operationId: 'testAiConnection',
    status: 200,
    response: connectionTestResponseSchema,
  })
  @ApiIdempotencyHeader()
  @ApiResponse({ status: 202, standardSchema: connectionTestResponseSchema })
  async connectionTest(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Body({ schema: connectionTestSchema }) body: z.infer<typeof connectionTestSchema>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.ai.connectionTest(actor, tid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }

  @Get('features/:feature')
  @ApiEndpoint({ operationId: 'getAiFeature', status: 200, response: featureResponseSchema })
  getFeature(
    @CurrentActor() actor: Actor,
    @Param({ schema: featureParams }) { tenantId: tid, feature }: z.infer<typeof featureParams>,
  ) {
    return this.settings.getFeature(actor, tid, feature);
  }

  @Patch('features/:feature')
  @ApiEndpoint({ operationId: 'updateAiFeature', status: 200, response: featureResponseSchema })
  patchFeature(
    @CurrentActor() actor: Actor,
    @Param({ schema: featureParams }) { tenantId: tid, feature }: z.infer<typeof featureParams>,
    @Body({ schema: featurePatchSchema }) body: z.infer<typeof featurePatchSchema>,
  ) {
    return this.settings.patchFeature(actor, tid, feature, body);
  }

  @Get('features/:feature/template')
  @ApiEndpoint({ operationId: 'getAiTemplate', status: 200, response: templateResponseSchema })
  template(
    @CurrentActor() actor: Actor,
    @Param({ schema: featureParams }) { tenantId: tid, feature }: z.infer<typeof featureParams>,
  ) {
    return this.settings.template(actor, tid, feature);
  }

  @Post('features/:feature/preview')
  @ApiEndpoint({ operationId: 'previewAiTemplate', status: 200, response: previewResponseSchema })
  preview(
    @CurrentActor() actor: Actor,
    @Param({ schema: featureParams }) { tenantId: tid, feature }: z.infer<typeof featureParams>,
    @Body({ schema: previewSchema }) body: z.infer<typeof previewSchema>,
  ) {
    return this.settings.preview(actor, tid, feature, body.promptTemplate);
  }

  @Get('usage')
  @ApiEndpoint({ operationId: 'getAiUsage', status: 200, response: usageResponseSchema })
  usage(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: usageQuerySchema }) query: z.infer<typeof usageQuerySchema>,
  ) {
    return this.settings.usage(actor, tid, query);
  }
}
