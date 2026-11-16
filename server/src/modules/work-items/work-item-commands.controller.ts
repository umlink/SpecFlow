import { deleteQuery } from './work-item.dto.js';
import { Body, Delete, Query, Controller, Headers, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import type { ProjectItemParams } from '../../common/dto/project-params.dto.js';
import { taskStateResult } from '../tasks/dto/tasks.dto.js';
import { WorkItemCommandsService } from './work-item-commands.service.js';
import * as dto from './dto/work-item-commands.dto.js';

@ApiBearerAuth()
@ApiErrors()
@ApiTags('requirements')
@Controller('tenants/:tenantId/projects/:projectId/requirements/:id')
export class RequirementCommandsController {
  constructor(private readonly commands: WorkItemCommandsService) {}
  @Delete()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'deleteRequirement', status: 204 })
  async remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: deleteQuery }) query: z.infer<typeof deleteQuery>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.commands.remove(actor, tenantId, projectId, id, 'requirement', query.version, key);
  }

  @Post('transition')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'transitionRequirement',
    status: 200,
    response: dto.requirementCommandResult,
  })
  transitionRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.requirementTransition }) body: z.infer<typeof dto.requirementTransition>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'transition', body, key);
  }
  @Post('cancel')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'cancelRequirement',
    status: 200,
    response: dto.requirementCommandResult,
  })
  cancelRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.cancelBody }) body: z.infer<typeof dto.cancelBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'cancel', body, key);
  }
  @Post('reopen')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'reopenRequirement',
    status: 200,
    response: dto.requirementCommandResult,
  })
  reopenRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.requirementReopen }) body: z.infer<typeof dto.requirementReopen>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'reopen', body, key);
  }
  @Post('move-iteration')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'move_iterationRequirement',
    status: 200,
    response: dto.requirementCommandResult,
  })
  move_iterationRequirement(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.requirementMove }) body: z.infer<typeof dto.requirementMove>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.moveRequirement(actor, tenantId, projectId, id, body, key);
  }
}

@ApiBearerAuth()
@ApiErrors()
@ApiTags('tasks')
@Controller('tenants/:tenantId/projects/:projectId/tasks/:id')
export class TaskCommandsController {
  constructor(private readonly commands: WorkItemCommandsService) {}
  @Delete()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'deleteTask', status: 204 })
  async remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Query({ schema: deleteQuery }) query: z.infer<typeof deleteQuery>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.commands.remove(
      actor,
      params.tenantId,
      params.projectId,
      params.id,
      'task',
      query.version,
      key,
    );
  }

  @Post('transition')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'transitionTask', status: 200, response: taskStateResult })
  transitionTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Body({ schema: dto.taskTransition }) body: z.infer<typeof dto.taskTransition>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.taskState(
      actor,
      params.tenantId,
      params.projectId,
      params.id,
      'transition',
      body,
      key,
    );
  }
  @Post('cancel')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'cancelTask', status: 200, response: taskStateResult })
  cancelTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Body({ schema: dto.cancelBody }) body: z.infer<typeof dto.cancelBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.taskState(
      actor,
      params.tenantId,
      params.projectId,
      params.id,
      'cancel',
      body,
      key,
    );
  }
  @Post('reopen')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'reopenTask', status: 200, response: taskStateResult })
  reopenTask(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) params: ProjectItemParams,
    @Body({ schema: dto.taskReopen }) body: z.infer<typeof dto.taskReopen>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.taskState(
      actor,
      params.tenantId,
      params.projectId,
      params.id,
      'reopen',
      body,
      key,
    );
  }
}
