import { Body, Controller, Get, Post, SerializeOptions, HttpCode } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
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
  @HttpCode(200)
  @ApiOperation({ operationId: 'listMyTenants' })
  @ApiResponse({ status: 200, standardSchema: z.array(tenantSummarySchema) })
  // Nest serializes top-level arrays item by item; OpenAPI still describes the array.
  @SerializeOptions({ schema: tenantSummarySchema })
  listMyTenants(@CurrentActor() actor: Actor) {
    return this.service.myTenants(actor);
  }
  @Post('auth/switch-tenant')
  @HttpCode(200)
  @ApiOperation({ operationId: 'switchTenant' })
  @ApiResponse({ status: 200, standardSchema: dto.accessTokenSchema })
  @SerializeOptions({ schema: dto.accessTokenSchema })
  switchTenant(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.switchTenantSchema }) body: z.infer<typeof dto.switchTenantSchema>,
  ) {
    return this.service.switchTenant(actor, body.tenantId);
  }
  @Public()
  @Post('invitations/inspect')
  @HttpCode(200)
  @ApiOperation({ operationId: 'inspectInvitation', security: [] })
  @ApiResponse({ status: 200, standardSchema: dto.invitationInspectSchema })
  @SerializeOptions({ schema: dto.invitationInspectSchema })
  inspectInvitation(
    @Body({ schema: dto.tokenBodySchema }) body: z.infer<typeof dto.tokenBodySchema>,
  ) {
    return this.service.inspect(body.token);
  }
  @Post('invitations/accept')
  @HttpCode(200)
  @ApiOperation({ operationId: 'acceptInvitation' })
  @ApiResponse({ status: 200, standardSchema: dto.memberSchema })
  @SerializeOptions({ schema: dto.memberSchema })
  acceptInvitation(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.tokenBodySchema }) body: z.infer<typeof dto.tokenBodySchema>,
  ) {
    return this.service.accept(actor, body.token);
  }
}
