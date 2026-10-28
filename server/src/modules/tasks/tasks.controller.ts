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
import { TasksService } from './tasks.service.js';
import * as dto from './dto/tasks.dto.js';
import { historyQuery, historyResponse } from '../work-items/work-item.dto.js';
@ApiBearerAuth()
@ApiTags('tasks')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}
  @Get('')
  @ApiOperation({ operationId: 'listTasks' })
  @ApiResponse({ status: 200, standardSchema: dto.taskList })
  @SerializeOptions({ schema: dto.taskList })
  listTasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Query({ schema: dto.taskQuery }) query: z.infer<typeof dto.taskQuery>,
  ) {
    return this.tasks.list(actor, tenantId, projectId, query);
  }
  @Get(':id')
  @ApiOperation({ operationId: 'getTask' })
  @ApiResponse({ status: 200, standardSchema: dto.taskResponse })
  @SerializeOptions({ schema: dto.taskResponse })
  getTask(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
  ) {
    return this.tasks.get(actor, tenantId, projectId, id);
  }
  @Post('')
  @ApiOperation({ operationId: 'createTask' })
  @ApiResponse({ status: 201, standardSchema: dto.taskResponse })
  @SerializeOptions({ schema: dto.taskResponse })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  createTask(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Body({ schema: dto.taskCreate }) body: z.infer<typeof dto.taskCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.tasks.create(actor, tenantId, projectId, body, key);
  }
  @Patch(':id')
  @ApiOperation({ operationId: 'updateTask' })
  @ApiResponse({ status: 200, standardSchema: dto.taskResponse })
  @SerializeOptions({ schema: dto.taskResponse })
  updateTask(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.taskPatch }) body: z.infer<typeof dto.taskPatch>,
  ) {
    return this.tasks.patch(actor, tenantId, projectId, id, body);
  }
  @Get(':id/history')
  @ApiOperation({ operationId: 'getTaskHistory' })
  @ApiResponse({ status: 200, standardSchema: historyResponse })
  @SerializeOptions({ schema: historyResponse })
  getTaskHistory(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>,
  ) {
    return this.tasks.history(actor, tenantId, projectId, id, query);
  }
}
