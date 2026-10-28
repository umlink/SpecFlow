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
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { IterationsService } from './iterations.service.js';
import * as dto from './dto/iterations.dto.js';
@ApiBearerAuth()
@ApiTags('iterations')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/iterations')
export class IterationsController {
  constructor(private readonly iterations: IterationsService) {}
  @Get('')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listIterations' })
  @ApiResponse({ status: 200, standardSchema: dto.iterationListResponse })
  @SerializeOptions({ schema: dto.iterationListResponse })
  listIterations(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Query({ schema: dto.iterationListQuery }) query: z.infer<typeof dto.iterationListQuery>,
  ) {
    return this.iterations.list(actor, tenantId, projectId, query);
  }
  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ operationId: 'getIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.iterationResponseSchema })
  @SerializeOptions({ schema: dto.iterationResponseSchema })
  getIteration(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.iterations.get(actor, tenantId, projectId, id);
  }
  @Post('')
  @HttpCode(201)
  @ApiOperation({ operationId: 'createIteration' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 201, standardSchema: dto.iterationResponseSchema })
  @SerializeOptions({ schema: dto.iterationResponseSchema })
  createIteration(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Body({ schema: dto.iterationCreateSchema }) body: z.infer<typeof dto.iterationCreateSchema>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.iterations.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @HttpCode(200)
  @ApiOperation({ operationId: 'updateIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.iterationResponseSchema })
  @SerializeOptions({ schema: dto.iterationResponseSchema })
  updateIteration(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.iterationPatchSchema }) body: z.infer<typeof dto.iterationPatchSchema>,
  ) {
    return this.iterations.patch(actor, tenantId, projectId, id, body);
  }
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'deleteIteration' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiResponse({ status: 204 })
  deleteIteration(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: dto.iterationDeleteQuery }) query: z.infer<typeof dto.iterationDeleteQuery>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.iterations.remove(actor, tenantId, projectId, id, query.version, key);
  }
}
