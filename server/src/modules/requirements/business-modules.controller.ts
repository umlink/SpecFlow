import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams, projectScopeParams } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { BusinessModulesService } from './business-modules.service.js';
import * as dto from './dto/business-modules.dto.js';
const itemParams = projectItemParams.extend({ moduleId: z.uuid() });

@ApiBearerAuth()
@ApiTags('requirements')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class BusinessModulesController {
  constructor(private readonly modules: BusinessModulesService) {}
  @Get('business-modules')
  @ApiEndpoint({
    operationId: 'listBusinessModuleOptions',
    status: 200,
    response: dto.businessModuleOptions,
  })
  options(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams }) p: z.infer<typeof projectScopeParams>,
    @Query({ schema: dto.businessModuleQuery }) q: z.infer<typeof dto.businessModuleQuery>,
  ) {
    return this.modules.options(actor, p.tenantId, p.projectId, q);
  }
  @Get('requirements/:id/business-modules')
  @ApiEndpoint({
    operationId: 'listRequirementBusinessModules',
    status: 200,
    response: dto.businessModuleList,
  })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) p: z.infer<typeof projectItemParams>,
  ) {
    return this.modules.list(actor, {
      tenantId: p.tenantId,
      projectId: p.projectId,
      requirementId: p.id,
    });
  }
  @Post('requirements/:id/business-modules/batch')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'addRequirementBusinessModules',
    status: 200,
    response: dto.businessModuleBatchResult,
  })
  batch(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) p: z.infer<typeof projectItemParams>,
    @Body({ schema: dto.businessModuleBatch }) body: z.infer<typeof dto.businessModuleBatch>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.modules.batch(
      actor,
      { tenantId: p.tenantId, projectId: p.projectId, requirementId: p.id },
      body,
      key,
    );
  }
  @Patch('requirements/:id/business-modules/:moduleId')
  @ApiEndpoint({
    operationId: 'updateRequirementBusinessModule',
    status: 200,
    response: dto.businessModuleUpdateResult,
  })
  patch(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) p: z.infer<typeof itemParams>,
    @Body({ schema: dto.businessModulePatch }) body: z.infer<typeof dto.businessModulePatch>,
  ) {
    return this.modules.patch(
      actor,
      { tenantId: p.tenantId, projectId: p.projectId, requirementId: p.id },
      p.moduleId,
      body,
    );
  }
  @Delete('requirements/:id/business-modules/:moduleId')
  @ApiEndpoint({
    operationId: 'deleteRequirementBusinessModule',
    status: 200,
    response: dto.businessModuleDeleteResult,
  })
  remove(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) p: z.infer<typeof itemParams>,
    @Body({ schema: dto.businessModuleDelete }) body: z.infer<typeof dto.businessModuleDelete>,
  ) {
    return this.modules.remove(
      actor,
      { tenantId: p.tenantId, projectId: p.projectId, requirementId: p.id },
      p.moduleId,
      body,
    );
  }
}
