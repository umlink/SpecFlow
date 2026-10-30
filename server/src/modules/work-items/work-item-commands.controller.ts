import { deleteQuery } from './work-item.dto.js';
import {
  Body,
  Delete,
  Query,
  Controller,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import type { ProjectItemParams } from '../../common/dto/project-params.dto.js';
import { requirementResponse } from '../requirements/dto/requirements.dto.js';
import { taskResponse } from '../tasks/dto/tasks.dto.js';
import { WorkItemCommandsService } from './work-item-commands.service.js';
import * as dto from './dto/work-item-commands.dto.js';

@ApiBearerAuth()
@ApiErrors()
@ApiTags('requirements')
@Controller('tenants/:tenantId/projects/:projectId/requirements/:id')
export class RequirementCommandsController {
  constructor(private readonly commands: WorkItemCommandsService) {}
  @Delete()
  @HttpCode(204)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'deleteRequirement' })
  @ApiResponse({ status: 204 })
  async remove(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Query({ schema: deleteQuery }) query: z.infer<typeof deleteQuery>,
    @Headers('idempotency-key') key: string,
  ) {
    await this.commands.remove(actor, tenantId, projectId, id, 'requirement', query.version, key);
  }

  @Post('transition')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'transitionRequirement' })
  @ApiResponse({ status: 200, standardSchema: requirementResponse })
  @SerializeOptions({ schema: requirementResponse })
  transitionRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.requirementTransition }) body: z.infer<typeof dto.requirementTransition>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'transition', body, key);
  }
  @Post('cancel')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'cancelRequirement' })
  @ApiResponse({ status: 200, standardSchema: requirementResponse })
  @SerializeOptions({ schema: requirementResponse })
  cancelRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.cancelBody }) body: z.infer<typeof dto.cancelBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'cancel', body, key);
  }
  @Post('reopen')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'reopenRequirement' })
  @ApiResponse({ status: 200, standardSchema: requirementResponse })
  @SerializeOptions({ schema: requirementResponse })
  reopenRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
    @Body({ schema: dto.requirementReopen }) body: z.infer<typeof dto.requirementReopen>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.commands.requirementState(actor, tenantId, projectId, id, 'reopen', body, key);
  }
  @Post('move-iteration')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'move_iterationRequirement' })
  @ApiResponse({ status: 200, standardSchema: requirementResponse })
  @SerializeOptions({ schema: requirementResponse })
  move_iterationRequirement(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tenantId: string,
    @Param('projectId', new ParseUUIDPipe({ version: '7' })) projectId: string,
    @Param('id', new ParseUUIDPipe({ version: '7' })) id: string,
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
  @ApiEndpoint({ operationId: 'transitionTask', status: 200, response: taskResponse })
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
  @ApiEndpoint({ operationId: 'cancelTask', status: 200, response: taskResponse })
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
  @ApiEndpoint({ operationId: 'reopenTask', status: 200, response: taskResponse })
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
