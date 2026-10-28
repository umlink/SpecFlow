import {
  Body,
  Controller,
  Get,
  Headers,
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
import { RequirementsService } from './requirements.service.js';
import * as dto from './dto/requirements.dto.js';
import { historyQuery, historyResponse } from '../work-items/work-item.dto.js';
@ApiBearerAuth()
@ApiTags('requirements')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements')
export class RequirementsController {
  constructor(private readonly requirements: RequirementsService) {}
  @Get('')
  @ApiOperation({ operationId: 'listRequirements' })
  @ApiResponse({ status: 200, standardSchema: dto.requirementList })
  @SerializeOptions({ schema: dto.requirementList })
  listRequirements(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Query({ schema: dto.requirementQuery }) query: z.infer<typeof dto.requirementQuery>,
  ) {
    return this.requirements.list(actor, tenantId, projectId, query);
  }
  @Get(':id')
  @ApiOperation({ operationId: 'getRequirement' })
  @ApiResponse({ status: 200, standardSchema: dto.requirementResponse })
  @SerializeOptions({ schema: dto.requirementResponse })
  getRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.requirements.get(actor, tenantId, projectId, id);
  }
  @Post('')
  @ApiOperation({ operationId: 'createRequirement' })
  @ApiResponse({ status: 201, standardSchema: dto.requirementResponse })
  @SerializeOptions({ schema: dto.requirementResponse })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  createRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Body({ schema: dto.requirementCreate }) body: z.infer<typeof dto.requirementCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.requirements.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @ApiOperation({ operationId: 'updateRequirement' })
  @ApiResponse({ status: 200, standardSchema: dto.requirementResponse })
  @SerializeOptions({ schema: dto.requirementResponse })
  updateRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.requirementPatch }) body: z.infer<typeof dto.requirementPatch>,
  ) {
    return this.requirements.patch(actor, tenantId, projectId, id, body);
  }
  @Get(':id/history')
  @ApiOperation({ operationId: 'getRequirementHistory' })
  @ApiResponse({ status: 200, standardSchema: historyResponse })
  @SerializeOptions({ schema: historyResponse })
  getRequirementHistory(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>,
  ) {
    return this.requirements.history(actor, tenantId, projectId, id, query);
  }
}
