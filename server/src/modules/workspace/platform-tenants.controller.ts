import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  SerializeOptions,
  HttpCode,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiResponse } from '@nestjs/swagger';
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
  @HttpCode(200)
  @ApiOperation({ operationId: 'listPlatformTenants' })
  @ApiResponse({ status: 200, standardSchema: dto.platformTenantListSchema })
  @SerializeOptions({ schema: dto.platformTenantListSchema })
  listPlatformTenants(
    @CurrentActor() actor: Actor,
    @Query({ schema: dto.paginationSchema }) query: z.infer<typeof dto.paginationSchema>,
  ) {
    return this.service.platformList(actor, query);
  }
  @Post('')
  @HttpCode(201)
  @ApiOperation({ operationId: 'createPlatformTenant' })
  @ApiResponse({ status: 201, standardSchema: dto.tenantCreatedSchema })
  @SerializeOptions({ schema: dto.tenantCreatedSchema })
  createPlatformTenant(
    @CurrentActor() actor: Actor,
    @Body({ schema: dto.createTenantSchema }) body: z.infer<typeof dto.createTenantSchema>,
  ) {
    return this.service.createTenant(actor, body);
  }
  @Post(':id/disable')
  @HttpCode(200)
  @ApiOperation({ operationId: 'disablePlatformTenant' })
  @ApiResponse({ status: 200, standardSchema: dto.tenantSchema })
  @SerializeOptions({ schema: dto.tenantSchema })
  disablePlatformTenant(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.versionBodySchema }) body: z.infer<typeof dto.versionBodySchema>,
  ) {
    return this.service.lifecycle(actor, id, body.version, 'disable');
  }
  @Post(':id/enable')
  @HttpCode(200)
  @ApiOperation({ operationId: 'enablePlatformTenant' })
  @ApiResponse({ status: 200, standardSchema: dto.tenantSchema })
  @SerializeOptions({ schema: dto.tenantSchema })
  enablePlatformTenant(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.versionBodySchema }) body: z.infer<typeof dto.versionBodySchema>,
  ) {
    return this.service.lifecycle(actor, id, body.version, 'enable');
  }
  @Post(':id/owner-invitations')
  @HttpCode(200)
  @ApiOperation({ operationId: 'replaceOwnerInvitation' })
  @ApiResponse({ status: 200, standardSchema: dto.invitationResponseSchema })
  @SerializeOptions({ schema: dto.invitationResponseSchema })
  replaceOwnerInvitation(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.ownerInvitationSchema }) body: z.infer<typeof dto.ownerInvitationSchema>,
  ) {
    return this.service.ownerInvitation(actor, id, body.ownerEmail, body.version);
  }
}
