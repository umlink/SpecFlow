import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidV7PathSchema, tenantScopeParams } from '../../common/dto/project-params.dto.js';
import { Controller, Get, Post, Delete, Param, Query, Body, Header } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import * as dto from './developer-access.dto.js';
const itemParams = tenantScopeParams.extend({ id: uuidV7PathSchema });

@ApiTags('developer-access')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/developer-tokens')
export class DeveloperTokensController {
  constructor(private readonly tokens: DeveloperTokensService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'listDeveloperTokens', status: 200, response: dto.tokenList })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: dto.tokenQuery }) query: z.infer<typeof dto.tokenQuery>,
  ) {
    return this.tokens.list(actor, tid, query);
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'createDeveloperToken', status: 200, response: dto.createdToken })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Body({ schema: dto.tokenCreate }) body: z.infer<typeof dto.tokenCreate>,
  ) {
    return this.tokens.create(actor, tid, body);
  }
  @Delete(':id')
  @ApiEndpoint({ operationId: 'revokeDeveloperToken', status: 204 })
  revoke(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) { tenantId: tid, id }: z.infer<typeof itemParams>,
  ) {
    return this.tokens.revoke(actor, tid, id);
  }
}
