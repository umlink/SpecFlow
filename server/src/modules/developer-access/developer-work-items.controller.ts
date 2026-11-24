import { Body, Controller, Header, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { Public } from '../identity/public.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { DeveloperRestGuard } from './developer-rest.guard.js';
import { DeveloperContextService } from './developer-context.service.js';
import { TestingCasesService } from '../testing/testing-cases.service.js';
import * as cases from '../testing/dto/testing.dto.js';
import { TasksService } from '../tasks/tasks.service.js';
import * as tasks from '../tasks/dto/tasks.dto.js';
import { DefectsService } from '../defects/defects.service.js';
import * as defects from '../defects/dto/defects.dto.js';
import { BusinessModulesService } from '../requirements/business-modules.service.js';
import {
  businessModulePatch,
  businessModuleUpdateResult,
} from '../requirements/dto/business-modules.dto.js';

const project = z.strictObject({ projectId: z.uuid() });
const caseTarget = project.extend({ caseId: z.uuid() });
const key = z.string().regex(/^[\x21-\x7e]{1,64}$/);
const queryCases = project.extend({ query: cases.testCaseQuery });
const createCase = project.extend({
  requirementId: z.uuid(),
  data: cases.testCaseCreate.extend({
    basisText: cases.testCaseCreate.shape.basisText.describe(
      'Non-null and required for new developer test case creation.',
    ),
  }),
  sources: cases.testCaseSources,
  idempotencyKey: key,
});
const updateCase = caseTarget.extend({ data: cases.testCasePatch, idempotencyKey: key });
const executeCase = caseTarget.extend({ data: cases.testCaseExecution, idempotencyKey: key });
const smokeCase = caseTarget.extend({ data: cases.testCaseSmoke, idempotencyKey: key });
const actionCase = caseTarget.extend({ data: cases.testCaseAction, idempotencyKey: key });
const createTask = project.extend({
  data: tasks.taskCreate.omit({ assigneeId: true }),
  idempotencyKey: key,
});
const updateTask = project.extend({
  taskId: z.uuid(),
  data: tasks.taskPatch.pick({
    version: true,
    title: true,
    descriptionMd: true,
    priority: true,
    estimateHours: true,
    dueDate: true,
  }),
});
const createDefect = project.extend({
  data: defects.defectCreate.omit({ assigneeId: true }),
  idempotencyKey: key,
});
const updateDefect = project.extend({
  defectId: z.uuid(),
  data: defects.defectPatch.pick({
    version: true,
    title: true,
    descriptionMd: true,
    severity: true,
    scene: true,
    category: true,
    priority: true,
  }),
});
const renameModule = project.extend({
  requirementId: z.uuid(),
  moduleId: z.uuid(),
  data: businessModulePatch,
});

@ApiTags('developer-rest')
@ApiBearerAuth()
@ApiErrors()
@Public()
@UseGuards(DeveloperRestGuard)
@Controller('developer')
export class DeveloperWorkItemsController {
  constructor(
    private readonly cases: TestingCasesService,
    private readonly tasks: TasksService,
    private readonly defects: DefectsService,
    private readonly modules: BusinessModulesService,
    private readonly context: DeveloperContextService,
  ) {}
  private tenant(actor: Actor) {
    if (!actor.tenantId) throw new BusinessError(401, 'AUTH_REQUIRED');
    return actor.tenantId;
  }
  private read<T>(actor: Actor, projectId: string, action: () => Promise<T>) {
    return runHeavyQuery(this.tenant(actor), async () => {
      const result = await action();
      await this.context.authorize(actor, projectId);
      if (Buffer.byteLength(JSON.stringify(result)) > 1024 * 1024)
        throw new BusinessError(413, 'TOO_LARGE');
      return result;
    });
  }
  @Post('test-cases/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerTestCases', status: 200, response: cases.testCaseList })
  queryCases(
    @CurrentActor() actor: Actor,
    @Body({ schema: queryCases }) input: z.infer<typeof queryCases>,
  ) {
    return this.read(actor, input.projectId, () =>
      this.cases.list(actor, this.tenant(actor), input.projectId, input.query),
    );
  }
  @Post('test-cases/context')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerTestCase', status: 200, response: cases.testCaseResponse })
  getCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: caseTarget }) input: z.infer<typeof caseTarget>,
  ) {
    return this.read(actor, input.projectId, () =>
      this.cases.get(actor, this.tenant(actor), input.projectId, input.caseId),
    );
  }
  @Post('test-cases')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCreateTestCase',
    status: 200,
    response: cases.testCaseResponse,
  })
  createCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: createCase }) input: z.infer<typeof createCase>,
  ) {
    return this.cases.create(
      actor,
      this.tenant(actor),
      input.projectId,
      input.requirementId,
      input.data,
      input.idempotencyKey,
      input.sources,
    );
  }
  @Post('test-cases/update')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerUpdateTestCase',
    status: 200,
    response: cases.testCaseResponse,
  })
  updateCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateCase }) input: z.infer<typeof updateCase>,
  ) {
    return this.cases.patch(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('test-cases/execution-status')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerTestCaseExecution',
    status: 200,
    response: cases.testCaseResponse,
  })
  executeCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: executeCase }) input: z.infer<typeof executeCase>,
  ) {
    return this.cases.setExecutionStatus(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('test-cases/smoke-status')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerTestCaseSmoke',
    status: 200,
    response: cases.testCaseResponse,
  })
  recordSmoke(
    @CurrentActor() actor: Actor,
    @Body({ schema: smokeCase }) input: z.infer<typeof smokeCase>,
  ) {
    return this.cases.setSmokeStatus(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('test-cases/delete')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerDeleteTestCase',
    status: 200,
    response: cases.testCaseDeleted,
  })
  deleteCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: actionCase }) input: z.infer<typeof actionCase>,
  ) {
    return this.cases.remove(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('test-cases/retire')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRetireTestCase',
    status: 200,
    response: cases.testCaseResponse,
  })
  retireCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: actionCase }) input: z.infer<typeof actionCase>,
  ) {
    return this.cases.retireOrRestore(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      'retire',
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('test-cases/restore')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRestoreTestCase',
    status: 200,
    response: cases.testCaseResponse,
  })
  restoreCase(
    @CurrentActor() actor: Actor,
    @Body({ schema: actionCase }) input: z.infer<typeof actionCase>,
  ) {
    return this.cases.retireOrRestore(
      actor,
      this.tenant(actor),
      input.projectId,
      input.caseId,
      'restore',
      input.data,
      input.idempotencyKey,
    );
  }
  @Post('tasks')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerCreateTask', status: 200, response: tasks.taskResponse })
  createTask(
    @CurrentActor() actor: Actor,
    @Body({ schema: createTask }) input: z.infer<typeof createTask>,
  ) {
    return this.tasks.create(
      actor,
      this.tenant(actor),
      input.projectId,
      { ...input.data, assigneeId: actor.userId },
      input.idempotencyKey,
    );
  }
  @Post('tasks/update')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'developerUpdateTask', status: 200, response: tasks.taskWriteResult })
  updateTask(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateTask }) input: z.infer<typeof updateTask>,
  ) {
    return this.tasks.patch(actor, this.tenant(actor), input.projectId, input.taskId, input.data);
  }
  @Post('defects')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerCreateDefect',
    status: 200,
    response: defects.defectResponse,
  })
  createDefect(
    @CurrentActor() actor: Actor,
    @Body({ schema: createDefect }) input: z.infer<typeof createDefect>,
  ) {
    return this.defects.create(
      actor,
      this.tenant(actor),
      input.projectId,
      { ...input.data, assigneeId: actor.userId },
      input.idempotencyKey,
    );
  }
  @Post('defects/update')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerUpdateDefect',
    status: 200,
    response: defects.defectResponse,
  })
  updateDefect(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateDefect }) input: z.infer<typeof updateDefect>,
  ) {
    return this.defects.patch(
      actor,
      this.tenant(actor),
      input.projectId,
      input.defectId,
      input.data,
    );
  }
  @Post('requirements/business-modules/update')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerUpdateBusinessModule',
    status: 200,
    response: businessModuleUpdateResult,
  })
  renameModule(
    @CurrentActor() actor: Actor,
    @Body({ schema: renameModule }) input: z.infer<typeof renameModule>,
  ) {
    return this.modules.patch(
      actor,
      {
        tenantId: this.tenant(actor),
        projectId: input.projectId,
        requirementId: input.requirementId,
      },
      input.moduleId,
      input.data,
    );
  }
}
