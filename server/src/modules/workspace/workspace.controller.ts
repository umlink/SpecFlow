import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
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
@ApiTags('workspace')
@ApiBearerAuth()
@Controller('tenants/:tenantId')
export class WorkspaceController {
  constructor(private readonly service: WorkspaceService) {}
  @Get('settings')
  @HttpCode(200)
  @ApiOperation({ operationId: 'getTenantSettings' })
  @ApiResponse({ status: 200, standardSchema: dto.settingsResponseSchema })
  @SerializeOptions({ schema: dto.settingsResponseSchema })
  getTenantSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
  ) {
    return this.service.settings(actor, tenantId);
  }
  @Patch('settings')
  @HttpCode(200)
  @ApiOperation({ operationId: 'updateTenantSettings' })
  @ApiResponse({ status: 200, standardSchema: dto.settingsResponseSchema })
  @SerializeOptions({ schema: dto.settingsResponseSchema })
  updateTenantSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.settingsPatchSchema }) body: z.infer<typeof dto.settingsPatchSchema>,
  ) {
    return this.service.updateSettings(actor, tenantId, body);
  }
  @Get('members')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listTenantMembers' })
  @ApiResponse({ status: 200, standardSchema: dto.memberListSchema })
  @SerializeOptions({ schema: dto.memberListSchema })
  listTenantMembers(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Query({ schema: dto.memberQuerySchema }) query: z.infer<typeof dto.memberQuerySchema>,
  ) {
    return this.service.members(actor, tenantId, query);
  }
  @Post('members/:userId/role')
  @HttpCode(200)
  @ApiOperation({ operationId: 'changeTenantMemberRole' })
  @ApiResponse({ status: 200, standardSchema: dto.memberSchema })
  @SerializeOptions({ schema: dto.memberSchema })
  changeTenantMemberRole(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('userId', { schema: dto.uuidSchema }) userId: string,
    @Body({ schema: dto.roleSchema }) body: z.infer<typeof dto.roleSchema>,
  ) {
    return this.service.memberRole(actor, tenantId, userId, body.role);
  }
  @Post('members/:userId/disable')
  @HttpCode(200)
  @ApiOperation({ operationId: 'disableTenantMember' })
  @ApiResponse({ status: 200, standardSchema: dto.memberSchema })
  @SerializeOptions({ schema: dto.memberSchema })
  disableTenantMember(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('userId', { schema: dto.uuidSchema }) userId: string,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'disable', body.confirmUnassign);
  }
  @Post('members/:userId/restore')
  @HttpCode(200)
  @ApiOperation({ operationId: 'restoreTenantMember' })
  @ApiResponse({ status: 200, standardSchema: dto.memberSchema })
  @SerializeOptions({ schema: dto.memberSchema })
  restoreTenantMember(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('userId', { schema: dto.uuidSchema }) userId: string,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'restore', body.confirmUnassign);
  }
  @Post('members/:userId/remove')
  @HttpCode(200)
  @ApiOperation({ operationId: 'removeTenantMember' })
  @ApiResponse({ status: 200, standardSchema: dto.memberSchema })
  @SerializeOptions({ schema: dto.memberSchema })
  removeTenantMember(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('userId', { schema: dto.uuidSchema }) userId: string,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'remove', body.confirmUnassign);
  }
  @Post('owner-transfer')
  @HttpCode(200)
  @ApiOperation({ operationId: 'transferTenantOwner' })
  @ApiResponse({ status: 200, standardSchema: dto.tenantSchema })
  @SerializeOptions({ schema: dto.tenantSchema })
  transferTenantOwner(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.transferSchema }) body: z.infer<typeof dto.transferSchema>,
  ) {
    return this.service.transferOwner(actor, tenantId, body.targetUserId, body.version);
  }
  @Get('invitations')
  @HttpCode(200)
  @ApiOperation({ operationId: 'listTenantInvitations' })
  @ApiResponse({ status: 200, standardSchema: dto.invitationListSchema })
  @SerializeOptions({ schema: dto.invitationListSchema })
  listTenantInvitations(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Query({ schema: dto.invitationQuerySchema }) query: z.infer<typeof dto.invitationQuerySchema>,
  ) {
    return this.service.invitations(actor, tenantId, query);
  }
  @Post('invitations')
  @HttpCode(201)
  @ApiOperation({ operationId: 'createTenantInvitation' })
  @ApiResponse({ status: 201, standardSchema: dto.invitationResponseSchema })
  @SerializeOptions({ schema: dto.invitationResponseSchema })
  createTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.inviteSchema }) body: z.infer<typeof dto.inviteSchema>,
  ) {
    return this.service.createInvitation(actor, tenantId, body.email);
  }
  @Post('invitations/:id/revoke')
  @HttpCode(200)
  @ApiOperation({ operationId: 'revokeTenantInvitation' })
  @ApiResponse({ status: 200, standardSchema: dto.invitationListItemSchema })
  @SerializeOptions({ schema: dto.invitationListItemSchema })
  revokeTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.emptySchema }) _body: z.infer<typeof dto.emptySchema>,
  ) {
    return this.service.invitationAction(actor, tenantId, id, 'revoke');
  }
  @Post('invitations/:id/regenerate')
  @HttpCode(200)
  @ApiOperation({ operationId: 'regenerateTenantInvitation' })
  @ApiResponse({ status: 200, standardSchema: dto.invitationResponseSchema })
  @SerializeOptions({ schema: dto.invitationResponseSchema })
  regenerateTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Param('id', { schema: dto.uuidSchema }) id: string,
    @Body({ schema: dto.emptySchema }) _body: z.infer<typeof dto.emptySchema>,
  ) {
    return this.service.invitationAction(actor, tenantId, id, 'regenerate');
  }
}
