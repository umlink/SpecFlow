import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { Body, Controller, Get, Post, Param, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { WorkspaceService } from './workspace.service.js';
import * as dto from './dto/workspace.dto.js';
@ApiErrors()
@ApiTags('platform')
@ApiBearerAuth()
@Controller('platform/tenants')
export class PlatformTenantsController {
  constructor(private readonly service: WorkspaceService) {}
  @Get('')
  @ApiEndpoint({
    operationId: 'listPlatformTenants',
    status: 200,
    response: dto.platformTenantListSchema,
  })
  listPlatformTenants(
    @CurrentActor() actor: Actor,
    @Query({ schema: dto.paginationSchema }) query: z.infer<typeof dto.paginationSchema>,
  ) {
    return this.service.platformList(actor, query);
  }
  @Post('')
  @ApiEndpoint({
    operationId: 'createPlatformTenant',
    status: 201,
    response: dto.tenantCreatedSchema,
  })
  createPlatformTenant(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.createTenantSchema }) body: z.infer<typeof dto.createTenantSchema>,
  ) {
    return this.service.createTenant(actor, body);
  }
  @Post(':id/disable')
  @ApiEndpoint({ operationId: 'disablePlatformTenant', status: 200, response: dto.tenantSchema })
  disablePlatformTenant(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.versionBodySchema }) body: z.infer<typeof dto.versionBodySchema>,
  ) {
    return this.service.lifecycle(actor, id, body.version, 'disable');
  }
  @Post(':id/enable')
  @ApiEndpoint({ operationId: 'enablePlatformTenant', status: 200, response: dto.tenantSchema })
  enablePlatformTenant(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.versionBodySchema }) body: z.infer<typeof dto.versionBodySchema>,
  ) {
    return this.service.lifecycle(actor, id, body.version, 'enable');
  }
  @Post(':id/owner-invitations')
  @ApiEndpoint({
    operationId: 'replaceOwnerInvitation',
    status: 200,
    response: dto.invitationResponseSchema,
  })
  replaceOwnerInvitation(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.ownerInvitationSchema }) body: z.infer<typeof dto.ownerInvitationSchema>,
  ) {
    return this.service.ownerInvitation(actor, id, body.ownerEmail, body.version);
  }
}
