import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { Public } from '../identity/public.js';
import { tenantSummarySchema } from '../identity/dto/auth.dto.js';
import { WorkspaceService } from './workspace.service.js';
import * as dto from './dto/workspace.dto.js';
@ApiErrors()
@ApiTags('workspace')
@ApiBearerAuth()
@Controller()
export class WorkspaceGlobalController {
  constructor(private readonly service: WorkspaceService) {}
  @Get('me/tenants')
  // Nest serializes top-level arrays item by item; OpenAPI still describes the array.
  @ApiEndpoint({
    operationId: 'listMyTenants',
    status: 200,
    response: z.array(tenantSummarySchema),
    serialize: tenantSummarySchema,
  })
  listMyTenants(@CurrentActor() actor: Actor) {
    return this.service.myTenants(actor);
  }
  @Post('auth/switch-tenant')
  @ApiEndpoint({ operationId: 'switchTenant', status: 200, response: dto.accessTokenSchema })
  switchTenant(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.switchTenantSchema }) body: z.infer<typeof dto.switchTenantSchema>,
  ) {
    return this.service.switchTenant(actor, body.tenantId);
  }
  @Public()
  @Post('invitations/inspect')
  @ApiEndpoint({
    operationId: 'inspectInvitation',
    security: [],
    status: 200,
    response: dto.invitationInspectSchema,
  })
  inspectInvitation(
    @Body({ schema: dto.tokenBodySchema }) body: z.infer<typeof dto.tokenBodySchema>,
  ) {
    return this.service.inspect(body.token);
  }
  @Post('invitations/accept')
  @ApiEndpoint({ operationId: 'acceptInvitation', status: 200, response: dto.memberSchema })
  acceptInvitation(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.tokenBodySchema }) body: z.infer<typeof dto.tokenBodySchema>,
  ) {
    return this.service.accept(actor, body.token);
  }
}
