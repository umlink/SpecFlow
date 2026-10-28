import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  ParseIntPipe,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { IterationExecutionService } from './iteration-execution.service.js';
import { iterationResponseSchema } from './dto/iterations.dto.js';
import * as dto from './dto/iteration-execution.dto.js';
@ApiBearerAuth()
@ApiErrors()
@ApiTags('iterations')
@Controller('tenants/:tenantId/projects/:projectId/iterations/:id')
export class IterationExecutionController {
  constructor(private readonly executions: IterationExecutionService) {}
  @Post('start')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'startIteration' })
  @ApiResponse({ status: 200, standardSchema: iterationResponseSchema })
  @SerializeOptions({ schema: iterationResponseSchema })
  start(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.executionCommand }) body: z.infer<typeof dto.executionCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.start(actor, tenantId, projectId, id, 'start', body, key);
  }
  @Post('reopen')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'reopenIteration' })
  @ApiResponse({ status: 200, standardSchema: iterationResponseSchema })
  @SerializeOptions({ schema: iterationResponseSchema })
  reopen(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.executionCommand }) body: z.infer<typeof dto.executionCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.start(actor, tenantId, projectId, id, 'reopen', body, key);
  }
  @Post('close')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'closeIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.closeResponse })
  @SerializeOptions({ schema: dto.closeResponse })
  close(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.closeCommand }) body: z.infer<typeof dto.closeCommand>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.executions.close(actor, tenantId, projectId, id, body, key);
  }
  @Get('close-preview')
  @ApiOperation({ operationId: 'previewIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.closePreview })
  @SerializeOptions({ schema: dto.closePreview })
  preview(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.executions.preview(actor, tenantId, projectId, id);
  }
  @Get('closes')
  @ApiOperation({ operationId: 'closesIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.closeListResponse })
  @SerializeOptions({ schema: dto.closeListResponse })
  closes(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: dto.closeListQuery }) query: z.infer<typeof dto.closeListQuery>,
  ) {
    return this.executions.closes(actor, tenantId, projectId, id, query);
  }
  @Get('closes/:seq')
  @ApiOperation({ operationId: 'closeDetailIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.closeDetail })
  @SerializeOptions({ schema: dto.closeDetail })
  closeDetail(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Param('seq', new ParseIntPipe()) seq: number,
  ) {
    return this.executions.closeDetail(actor, tenantId, projectId, id, seq);
  }
  @Get('burndown')
  @ApiOperation({ operationId: 'burndownIteration' })
  @ApiResponse({ status: 200, standardSchema: dto.burndownResponse })
  @SerializeOptions({ schema: dto.burndownResponse })
  burndown(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: dto.burndownQuery }) query: z.infer<typeof dto.burndownQuery>,
  ) {
    return this.executions.burndown(actor, tenantId, projectId, id, query);
  }
}
