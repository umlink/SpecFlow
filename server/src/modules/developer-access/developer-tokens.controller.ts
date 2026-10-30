import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  ParseUUIDPipe,
  HttpCode,
  SerializeOptions,
  Header,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { DeveloperTokensService } from './developer-tokens.service.js';
import * as dto from './developer-access.dto.js';

@ApiTags('developer-access')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/developer-tokens')
export class DeveloperTokensController {
  constructor(private readonly tokens: DeveloperTokensService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listDeveloperTokens' })
  @ApiResponse({ status: 200, standardSchema: dto.tokenList })
  @SerializeOptions({ schema: dto.tokenList })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Query({ schema: dto.tokenQuery }) query: z.infer<typeof dto.tokenQuery>,
  ) {
    return this.tokens.list(actor, tid, query);
  }
  @Post()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'createDeveloperToken' })
  @ApiResponse({ status: 201, standardSchema: dto.createdToken })
  @SerializeOptions({ schema: dto.createdToken })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Body({ schema: dto.tokenCreate }) body: z.infer<typeof dto.tokenCreate>,
  ) {
    return this.tokens.create(actor, tid, body);
  }
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'revokeDeveloperToken' })
  @ApiResponse({ status: 204 })
  revoke(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.tokens.revoke(actor, tid, id);
  }
}
