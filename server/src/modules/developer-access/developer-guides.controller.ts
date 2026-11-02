import { Body, Controller, Get, Header, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { DeveloperGuidesService } from './developer-guides.service.js';
import * as dto from './developer-guides.dto.js';

@ApiTags('developer-guides')
@ApiBearerAuth()
@ApiErrors()
@Controller('platform/developer-client-guides')
export class PlatformDeveloperGuidesController {
  constructor(private readonly service: DeveloperGuidesService) {}
  @Get()
  @ApiEndpoint({ operationId: 'listPlatformDeveloperGuides', status: 200, response: dto.guideList })
  list(
    @CurrentActor() actor: Actor,
    @Query({ schema: dto.guideQuery }) query: z.infer<typeof dto.guideQuery>,
  ) {
    return this.service.list(actor, query);
  }
  @Get(':id')
  @ApiEndpoint({ operationId: 'getPlatformDeveloperGuide', status: 200, response: dto.guideDetail })
  get(@CurrentActor() actor: Actor, @Param('id', { schema: uuidV7PathSchema }) id: string) {
    return this.service.get(actor, id);
  }
  @Post()
  @ApiEndpoint({
    operationId: 'createPlatformDeveloperGuide',
    status: 200,
    response: dto.guideDetail,
  })
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.guideBody }) body: z.infer<typeof dto.guideBody>,
  ) {
    return this.service.save(actor, body);
  }
  @Patch(':id')
  @ApiEndpoint({
    operationId: 'updatePlatformDeveloperGuide',
    status: 200,
    response: dto.guideDetail,
  })
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: uuidV7PathSchema }) id: string,
    @Body({ schema: dto.guideBody }) body: z.infer<typeof dto.guideBody>,
  ) {
    return this.service.save(actor, body, id);
  }
}

@ApiTags('developer-guides')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/developer-client-guides')
export class TenantDeveloperGuidesController {
  constructor(private readonly service: DeveloperGuidesService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'listDeveloperGuides', status: 200, response: dto.guideList })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tenantId: string,
    @Query({ schema: dto.guideQuery }) query: z.infer<typeof dto.guideQuery>,
  ) {
    return this.service.list(actor, query, tenantId);
  }
  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'getDeveloperGuide', status: 200, response: dto.guideDetail })
  get(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tenantId: string,
    @Param('id', { schema: uuidV7PathSchema }) id: string,
  ) {
    return this.service.get(actor, id, tenantId);
  }
}
