import { Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectScopeParams, projectItemParams } from '../../common/dto/project-params.dto.js';
import type { ProjectScopeParams, ProjectItemParams } from '../../common/dto/project-params.dto.js';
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
  @Get()
  @ApiEndpoint({ operationId: 'listTasks', status: 200, response: dto.taskList })
  listTasks(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: ProjectScopeParams,
    @Query({ schema: dto.taskQuery }) query: z.infer<typeof dto.taskQuery>,
  ) {
    return this.tasks.list(actor, params.tenantId, params.projectId, query);
  }
  @Get(':id/children')
  @ApiEndpoint({ operationId: 'listChildTasks', status: 200, response: dto.childTasksResponse })
  children(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) { tenantId, projectId, id }: ProjectItemParams,
  ) {
    return this.tasks.children(actor, tenantId, projectId, id);
  }
  @Get(':id')
  @ApiEndpoint({ operationId: 'getTask', status: 200, response: dto.taskResponse })
  getTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
  ) {
    return this.tasks.get(actor, params.tenantId, params.projectId, params.id);
  }
  @Post()
  @ApiEndpoint({ operationId: 'createTask', status: 200, response: dto.taskResponse })
  @ApiIdempotencyHeader()
  createTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) params: ProjectScopeParams,
    @Body({ schema: dto.taskCreate }) body: z.infer<typeof dto.taskCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.tasks.create(actor, params.tenantId, params.projectId, body, key);
  }
  @Patch(':id')
  @ApiEndpoint({ operationId: 'updateTask', status: 200, response: dto.taskWriteResult })
  updateTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Body({ schema: dto.taskPatch }) body: z.infer<typeof dto.taskPatch>,
  ) {
    return this.tasks.patch(actor, params.tenantId, params.projectId, params.id, body);
  }
  @Get(':id/history')
  @ApiEndpoint({ operationId: 'getTaskHistory', status: 200, response: historyResponse })
  getTaskHistory(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Query({ schema: historyQuery }) query: z.infer<typeof historyQuery>,
  ) {
    return this.tasks.history(actor, params.tenantId, params.projectId, params.id, query);
  }
}
