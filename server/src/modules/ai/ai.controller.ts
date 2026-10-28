import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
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
  @ApiOperation({ operationId: 'getAiAvailability' })
  @ApiResponse({ status: 200, standardSchema: availabilityResponseSchema })
  @SerializeOptions({ schema: availabilityResponseSchema })
  availability(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
  ) {
    return this.settings.availability(actor, tid);
  }

  @Get('settings')
  @ApiOperation({ operationId: 'getAiSettings' })
  @ApiResponse({ status: 200, standardSchema: settingsResponseSchema })
  @SerializeOptions({ schema: settingsResponseSchema })
  getSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
  ) {
    return this.settings.getSettings(actor, tid);
  }

  @Patch('settings')
  @ApiOperation({ operationId: 'updateAiSettings' })
  @ApiResponse({ status: 200, standardSchema: settingsResponseSchema })
  @SerializeOptions({ schema: settingsResponseSchema })
  patchSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Body({ schema: settingsPatchSchema }) body: z.infer<typeof settingsPatchSchema>,
  ) {
    return this.settings.patchSettings(actor, tid, body);
  }

  @Get('providers')
  @ApiOperation({ operationId: 'listAiProviders' })
  @ApiResponse({ status: 200, standardSchema: providerListSchema })
  @SerializeOptions({ schema: providerListSchema })
  providers(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Query({ schema: providerListQuerySchema }) query: z.infer<typeof providerListQuerySchema>,
  ) {
    return this.settings.providers(actor, tid, query);
  }

  @Post('providers')
  @ApiOperation({ operationId: 'createAiProvider' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 201, standardSchema: providerResponseSchema })
  @SerializeOptions({ schema: providerResponseSchema })
  createProvider(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Body({ schema: providerCreateSchema }) body: z.infer<typeof providerCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.settings.createProvider(actor, tid, body, key);
  }

  @Patch('providers/:providerId')
  @ApiOperation({ operationId: 'updateAiProvider' })
  @ApiResponse({ status: 200, standardSchema: providerResponseSchema })
  @SerializeOptions({ schema: providerResponseSchema })
  patchProvider(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('providerId', new ParseUUIDPipe({ version: '7' })) providerId: string,
    @Body({ schema: providerPatchSchema }) body: z.infer<typeof providerPatchSchema>,
  ) {
    return this.settings.patchProvider(actor, tid, providerId, body);
  }

  @Delete('providers/:providerId')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteAiProvider' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 204, description: 'Provider deleted.' })
  deleteProvider(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('providerId', new ParseUUIDPipe({ version: '7' })) providerId: string,
    @Query({ schema: deleteQuerySchema }) query: z.infer<typeof deleteQuerySchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.settings.deleteProvider(actor, tid, providerId, query.version, key);
  }

  @Post('connection-tests')
  @HttpCode(200)
  @ApiOperation({ operationId: 'testAiConnection' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 200, standardSchema: connectionTestResponseSchema })
  @ApiResponse({ status: 202, standardSchema: connectionTestResponseSchema })
  @SerializeOptions({ schema: connectionTestResponseSchema })
  async connectionTest(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Body({ schema: connectionTestSchema }) body: z.infer<typeof connectionTestSchema>,
    @Headers('idempotency-key') key: string,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.ai.connectionTest(actor, tid, body, key);
    if (result.status === 'processing') reply.code(202);
    return result;
  }

  @Get('features/:feature')
  @ApiOperation({ operationId: 'getAiFeature' })
  @ApiResponse({ status: 200, standardSchema: featureResponseSchema })
  @SerializeOptions({ schema: featureResponseSchema })
  getFeature(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('feature', { schema: featureSchema }) feature: z.infer<typeof featureSchema>,
  ) {
    return this.settings.getFeature(actor, tid, feature);
  }

  @Patch('features/:feature')
  @ApiOperation({ operationId: 'updateAiFeature' })
  @ApiResponse({ status: 200, standardSchema: featureResponseSchema })
  @SerializeOptions({ schema: featureResponseSchema })
  patchFeature(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('feature', { schema: featureSchema }) feature: z.infer<typeof featureSchema>,
    @Body({ schema: featurePatchSchema }) body: z.infer<typeof featurePatchSchema>,
  ) {
    return this.settings.patchFeature(actor, tid, feature, body);
  }

  @Get('features/:feature/template')
  @ApiOperation({ operationId: 'getAiTemplate' })
  @ApiResponse({ status: 200, standardSchema: templateResponseSchema })
  @SerializeOptions({ schema: templateResponseSchema })
  template(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('feature', { schema: featureSchema }) feature: z.infer<typeof featureSchema>,
  ) {
    return this.settings.template(actor, tid, feature);
  }

  @Post('features/:feature/preview')
  @HttpCode(200)
  @ApiOperation({ operationId: 'previewAiTemplate' })
  @ApiResponse({ status: 200, standardSchema: previewResponseSchema })
  @SerializeOptions({ schema: previewResponseSchema })
  preview(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('feature', { schema: featureSchema }) feature: z.infer<typeof featureSchema>,
    @Body({ schema: previewSchema }) body: z.infer<typeof previewSchema>,
  ) {
    return this.settings.preview(actor, tid, feature, body.promptTemplate);
  }

  @Get('usage')
  @ApiOperation({ operationId: 'getAiUsage' })
  @ApiResponse({ status: 200, standardSchema: usageResponseSchema })
  @SerializeOptions({ schema: usageResponseSchema })
  usage(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Query({ schema: usageQuerySchema }) query: z.infer<typeof usageQuerySchema>,
  ) {
    return this.settings.usage(actor, tid, query);
  }
}
