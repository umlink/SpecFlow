import { Body, Controller, Headers, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import {
  BusinessModuleGenerationService,
  moduleGenerationBody,
  moduleGenerationResponse,
} from './business-module-generation.service.js';
@ApiBearerAuth()
@ApiTags('ai')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/requirements/:id/business-modules')
export class BusinessModuleGenerationController {
  constructor(private readonly generation: BusinessModuleGenerationService) {}
  @Post('generate')
  @ApiIdempotencyHeader()
  @ApiEndpoint({
    operationId: 'generateRequirementBusinessModules',
    status: 200,
    response: moduleGenerationResponse,
  })
  generate(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams }) p: z.infer<typeof projectItemParams>,
    @Body({ schema: moduleGenerationBody }) body: z.infer<typeof moduleGenerationBody>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.generation.generate(
      actor,
      { tenantId: p.tenantId, projectId: p.projectId, requirementId: p.id },
      body,
      key,
    );
  }
}
