import { DeveloperDefectsService } from './developer-defects.service.js';
import { BusinessModulesService } from '../requirements/business-modules.service.js';
import {
  businessModuleBatch,
  businessModuleList,
  businessModuleBatchResult,
} from '../requirements/dto/business-modules.dto.js';
import {
  myDefectsInput,
  myDefectsResponse,
  getDefectContextInput,
  developerDefectContextResponse,
  developerDefectStateInput,
  developerDefectFixInput,
} from './developer-defects.dto.js';
import { defectResponse } from '../defects/dto/defects.dto.js';
import { Body, Controller, Header, Headers, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { Public } from '../identity/public.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { requirementList } from '../requirements/dto/requirements.dto.js';
import { commentsResponse } from '../comments/dto/comments.dto.js';
import { historyResponse } from '../work-items/work-item.dto.js';
import { DeveloperSessionService } from './developer-session.service.js';
import { DeveloperRestGuard } from './developer-rest.guard.js';
import {
  DeveloperContextService,
  tenantInput,
  projectListInput,
  availableIterationsInput,
  requirementsInput,
  requirementInput,
  taskInput,
  myTasksInput,
  documentPageInput,
} from './developer-context.service.js';
import { DeveloperPlanningService } from './developer-planning.service.js';
import { createRequirementTasksInput, planningCommit } from './developer-planning.dto.js';
import { DeveloperTasksService } from './developer-tasks.service.js';
import { updateMyTaskInput, completeMyTaskInput } from './developer-task.dto.js';
import { DeveloperAuthoringService } from './developer-authoring.service.js';
import {
  createRequirementInput,
  createRequirementResponse,
  resourceUploadQuery,
  resourceUploadResponse,
  createResourceInput,
  createResourceResponse,
  updateRequirementInput,
  updateRequirementResponse,
  replaceResourceInput,
  replaceResourceResponse,
} from './developer-authoring.dto.js';
import * as dto from './developer-rest.dto.js';
import {
  DeveloperRequirementSyncService,
  requirementSyncInput,
  requirementSyncResponse,
} from './developer-requirement-sync.service.js';
const modulesQueryInput = z.strictObject({ projectId: z.uuid(), requirementId: z.uuid() });
const modulesBatchInput = businessModuleBatch.extend({
  projectId: z.uuid(),
  requirementId: z.uuid(),
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
import { ProjectCodingRulesService } from '../projects/project-coding-rules.service.js';
import { codingRulesQuery, codingRulesSnapshot } from '../projects/dto/project-coding-rules.dto.js';
import { TaskTechnicalPlansService } from '../tasks/task-technical-plans.service.js';
import {
  developerPlanQuery,
  developerPlanSave,
  technicalPlanResponse,
} from '../tasks/dto/task-technical-plans.dto.js';

@ApiTags('developer-rest')
@ApiBearerAuth()
@ApiErrors()
@Public() // Dedicated PAT exchange; the normal web guard must not accept PATs.
@Controller('developer')
export class DeveloperSessionController {
  constructor(private readonly sessions: DeveloperSessionService) {}
  @Post('token')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'exchangeDeveloperToken',
    status: 200,
    response: dto.sessionResponse,
    description:
      'Exchange an organization PAT in Authorization for a developer-only JWT; no refresh token.',
  })
  exchange(
    @Headers('authorization') header: string | undefined,
    @Body({ schema: tenantInput }) _input: z.infer<typeof tenantInput>,
  ) {
    return this.sessions.exchange(header);
  }
}

@ApiTags('developer-rest')
@ApiBearerAuth()
@ApiErrors()
@Public() // Replaced only here by DeveloperRestGuard; never an anonymous business API.
@UseGuards(DeveloperRestGuard)
@Controller('developer')
export class DeveloperRestController {
  constructor(
    private readonly modules: BusinessModulesService,
    private readonly context: DeveloperContextService,
    private readonly sync: DeveloperRequirementSyncService,
    private readonly planning: DeveloperPlanningService,
    private readonly tasks: DeveloperTasksService,
    private readonly defects: DeveloperDefectsService,
    private readonly authoring: DeveloperAuthoringService,
    private readonly codingRules: ProjectCodingRulesService,
    private readonly plans: TaskTechnicalPlansService,
  ) {}
  private async read<T>(actor: Actor, action: () => Promise<T>) {
    if (!actor.tenantId) throw new BusinessError(401, 'AUTH_REQUIRED');
    return runHeavyQuery(actor.tenantId, async () => {
      const value = await action();
      // Business services authorize their own reads; content services also recheck after cloud I/O.
      if (Buffer.byteLength(JSON.stringify(value)) > 1024 * 1024)
        throw new BusinessError(413, 'TOO_LARGE');
      return value;
    });
  }
  @Post('context')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerContext',
    status: 200,
    response: dto.tenantContextResponse,
  })
  who(
    @CurrentActor() actor: Actor,
    @Body({ schema: tenantInput }) _input: z.infer<typeof tenantInput>,
  ) {
    return this.read(actor, () => this.context.tenantContext(actor));
  }
  @Post('projects/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerProjects', status: 200, response: dto.projectsResponse })
  projects(
    @CurrentActor() actor: Actor,
    @Body({ schema: projectListInput }) input: z.infer<typeof projectListInput>,
  ) {
    return this.read(actor, () => this.context.listMyProjects(actor, input));
  }
  @Post('projects/coding-rules/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerProjectCodingRules',
    status: 200,
    response: codingRulesSnapshot,
  })
  projectCodingRules(
    @CurrentActor() actor: Actor,
    @Body({ schema: codingRulesQuery }) input: z.infer<typeof codingRulesQuery>,
  ) {
    return this.read(actor, async () => {
      const { version, contentMd } = await this.codingRules.get(
        actor,
        actor.tenantId ?? '',
        input.projectId,
      );
      return { version, contentMd: input.knownVersion === version ? null : contentMd };
    });
  }
  @Post('iterations/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerAvailableIterations',
    status: 200,
    response: dto.availableIterationsResponse,
    description:
      'List schedulable iterations visible in the current project for requirement creation.',
  })
  iterations(
    @CurrentActor() actor: Actor,
    @Body({ schema: availableIterationsInput }) input: z.infer<typeof availableIterationsInput>,
  ) {
    return this.read(actor, () => this.context.availableIterations(actor, input));
  }
  @Post('requirements/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerRequirements', status: 200, response: requirementList })
  requirements(
    @CurrentActor() actor: Actor,
    @Body({ schema: requirementsInput }) input: z.infer<typeof requirementsInput>,
  ) {
    return this.read(actor, () => this.context.listRequirements(actor, input));
  }
  @Post('requirements/sync')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementSync',
    status: 200,
    response: requirementSyncResponse,
    description:
      'Read a consistent requirement snapshot. Only changed sections are returned. Task and resource arrays replace the entire cached section.',
  })
  syncRequirement(
    @CurrentActor() actor: Actor,
    @Body({ schema: requirementSyncInput }) input: z.infer<typeof requirementSyncInput>,
  ) {
    return this.read(actor, () => this.sync.read(actor, input));
  }
  @Post('requirements/context')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementContext',
    status: 200,
    response: dto.requirementContextResponse,
  })
  requirement(
    @CurrentActor() actor: Actor,
    @Body({ schema: requirementInput }) input: z.infer<typeof requirementInput>,
  ) {
    return this.read(actor, () =>
      this.context.requirement(actor, input, AbortSignal.timeout(30000)),
    );
  }
  @Post('requirements')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCreateRequirement',
    status: 200,
    response: createRequirementResponse,
    description: 'Create a draft requirement assigned to the current user.',
  })
  createRequirement(
    @CurrentActor() actor: Actor,
    @Body({ schema: createRequirementInput }) input: z.infer<typeof createRequirementInput>,
  ) {
    return this.authoring.createRequirement(actor, input);
  }
  @Post('requirements/update')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerUpdateRequirement',
    status: 200,
    response: updateRequirementResponse,
  })
  updateRequirement(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateRequirementInput }) input: z.infer<typeof updateRequirementInput>,
  ) {
    return this.authoring.updateRequirement(actor, input);
  }
  @Post('requirements/business-modules/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementBusinessModules',
    status: 200,
    response: businessModuleList,
  })
  businessModules(
    @CurrentActor() actor: Actor,
    @Body({ schema: modulesQueryInput }) input: z.infer<typeof modulesQueryInput>,
  ) {
    if (!actor.tenantId) throw new BusinessError(401, 'AUTH_REQUIRED');
    return this.modules.list(actor, {
      tenantId: actor.tenantId,
      projectId: input.projectId,
      requirementId: input.requirementId,
    });
  }
  @Post('requirements/business-modules')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerAddRequirementBusinessModules',
    status: 200,
    response: businessModuleBatchResult,
  })
  addBusinessModules(
    @CurrentActor() actor: Actor,
    @Body({ schema: modulesBatchInput }) input: z.infer<typeof modulesBatchInput>,
  ) {
    if (!actor.tenantId) throw new BusinessError(401, 'AUTH_REQUIRED');
    const { projectId, requirementId, idempotencyKey, ...body } = input;
    return this.modules.batch(
      actor,
      { tenantId: actor.tenantId, projectId, requirementId },
      body,
      idempotencyKey,
    );
  }
  @Post('requirements/resources')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCreateRequirementResource',
    status: 200,
    response: createResourceResponse,
  })
  createResource(
    @CurrentActor() actor: Actor,
    @Body({ schema: createResourceInput }) input: z.infer<typeof createResourceInput>,
  ) {
    return this.authoring.createResource(actor, input);
  }
  @Post('requirements/resources/replace')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerReplaceRequirementResource',
    status: 200,
    response: replaceResourceResponse,
  })
  replaceResource(
    @CurrentActor() actor: Actor,
    @Body({ schema: replaceResourceInput }) input: z.infer<typeof replaceResourceInput>,
  ) {
    return this.authoring.replaceResource(actor, input);
  }
  @Post('requirements/resource-uploads')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiEndpoint({
    operationId: 'developerUploadRequirementResource',
    status: 200,
    response: resourceUploadResponse,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      additionalProperties: false,
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async uploadResource(
    @CurrentActor() actor: Actor,
    @Query({ schema: resourceUploadQuery }) query: z.infer<typeof resourceUploadQuery>,
    @Req() request: FastifyRequest,
  ) {
    if (!request.isMultipart()) throw new BusinessError(400, 'INVALID_MULTIPART');
    const cancel = new AbortController();
    request.raw.once('aborted', () => cancel.abort());
    const timer = setTimeout(
      () => request.raw.destroy(new Error('Upload receive timeout')),
      30_000,
    );
    timer.unref();
    try {
      return await this.authoring.uploadResource(actor, query, request.parts(), cancel.signal);
    } finally {
      clearTimeout(timer);
    }
  }
  @Post('tasks/context')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerTaskContext',
    status: 200,
    response: dto.taskContextResponse,
  })
  task(
    @CurrentActor() actor: Actor,
    @Body({ schema: taskInput }) input: z.infer<typeof taskInput>,
  ) {
    return this.read(actor, () => this.context.task(actor, input, AbortSignal.timeout(30000)));
  }
  @Post('tasks/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerMyTasks', status: 200, response: dto.myTasksResponse })
  myTasks(
    @CurrentActor() actor: Actor,
    @Body({ schema: myTasksInput }) input: z.infer<typeof myTasksInput>,
  ) {
    return this.read(actor, () => this.context.myTasks(actor, input));
  }
  @Post('comments/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerComments', status: 200, response: commentsResponse })
  comments(
    @CurrentActor() actor: Actor,
    @Body({ schema: documentPageInput }) input: z.infer<typeof documentPageInput>,
  ) {
    return this.read(actor, () => this.context.listComments(actor, input));
  }
  @Post('status-history/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerStatusHistory', status: 200, response: historyResponse })
  history(
    @CurrentActor() actor: Actor,
    @Body({ schema: documentPageInput }) input: z.infer<typeof documentPageInput>,
  ) {
    return this.read(actor, () => this.context.statusHistory(actor, input));
  }
  @Post('defects/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerMyDefects', status: 200, response: myDefectsResponse })
  myDefects(
    @CurrentActor() actor: Actor,
    @Body({ schema: myDefectsInput }) input: z.infer<typeof myDefectsInput>,
  ) {
    return this.read(actor, async () => {
      const result = await this.defects.listMine(actor, input);
      await Promise.all(
        [...new Set(result.items.map((item) => item.projectId))].map((id) =>
          this.context.authorize(actor, id),
        ),
      );
      return result;
    });
  }
  @Post('defects/context')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerDefectContext',
    status: 200,
    response: developerDefectContextResponse,
  })
  defect(
    @CurrentActor() actor: Actor,
    @Body({ schema: getDefectContextInput }) input: z.infer<typeof getDefectContextInput>,
  ) {
    return this.read(actor, () => this.defects.get(actor, input));
  }
  @Post('defects/state')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerDefectState', status: 200, response: defectResponse })
  defectState(
    @CurrentActor() actor: Actor,
    @Body({ schema: developerDefectStateInput }) input: z.infer<typeof developerDefectStateInput>,
  ) {
    return this.defects.update(actor, input, 'developer-rest');
  }
  @Post('defects/fix')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerDefectFix', status: 200, response: defectResponse })
  defectFix(
    @CurrentActor() actor: Actor,
    @Body({ schema: developerDefectFixInput }) input: z.infer<typeof developerDefectFixInput>,
  ) {
    return this.defects.reportFix(actor, input, 'developer-rest');
  }
  @Post('requirements/tasks')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCreateRequirementTasks',
    status: 200,
    response: planningCommit.extend({ replayed: z.boolean() }),
  })
  create(
    @CurrentActor() actor: Actor,
    @Body({ schema: createRequirementTasksInput })
    input: z.infer<typeof createRequirementTasksInput>,
  ) {
    return this.planning.createTasks(actor, input);
  }
  @Post('tasks/state')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerUpdateMyTask',
    status: 200,
    response: dto.taskWriteResponse,
  })
  state(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateMyTaskInput }) input: z.infer<typeof updateMyTaskInput>,
  ) {
    return this.tasks.update(actor, input, true);
  }
  @Post('tasks/technical-plan/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerTaskTechnicalPlan',
    status: 200,
    response: technicalPlanResponse,
  })
  plan(
    @CurrentActor() actor: Actor,
    @Body({ schema: developerPlanQuery }) input: z.infer<typeof developerPlanQuery>,
  ) {
    return this.read(actor, () =>
      this.plans.get(actor, actor.tenantId ?? '', input.projectId, input.taskId),
    );
  }
  @Post('tasks/technical-plan')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerSaveTaskTechnicalPlan',
    status: 200,
    response: technicalPlanResponse,
  })
  savePlan(
    @CurrentActor() actor: Actor,
    @Body({ schema: developerPlanSave }) input: z.infer<typeof developerPlanSave>,
  ) {
    const { projectId, taskId, idempotencyKey, ...body } = input;
    return this.plans.save(
      actor,
      actor.tenantId ?? '',
      projectId,
      taskId,
      body,
      idempotencyKey,
      true,
    );
  }
  @Post('tasks/complete')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCompleteMyTask',
    status: 200,
    response: dto.taskWriteResponse,
  })
  complete(
    @CurrentActor() actor: Actor,
    @Body({ schema: completeMyTaskInput }) input: z.infer<typeof completeMyTaskInput>,
  ) {
    return this.tasks.complete(actor, input);
  }
}
