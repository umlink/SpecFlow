import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { Body, Controller, Get, Post, Patch, Param, Query } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { WorkspaceService } from './workspace.service.js';
import * as dto from './dto/workspace.dto.js';
const memberParams = z.strictObject({ tenantId: dto.uuidSchema, userId: dto.uuidSchema });
const itemParams = z.strictObject({ tenantId: dto.uuidSchema, id: dto.uuidSchema });
@ApiErrors()
@ApiTags('workspace')
@ApiBearerAuth()
@Controller('tenants/:tenantId')
export class WorkspaceController {
  constructor(private readonly service: WorkspaceService) {}
  @Get('settings')
  @ApiEndpoint({
    operationId: 'getTenantSettings',
    status: 200,
    response: dto.settingsResponseSchema,
  })
  getTenantSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
  ) {
    return this.service.settings(actor, tenantId);
  }
  @Patch('settings')
  @ApiEndpoint({
    operationId: 'updateTenantSettings',
    status: 200,
    response: dto.settingsResponseSchema,
  })
  updateTenantSettings(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.settingsPatchSchema }) body: z.infer<typeof dto.settingsPatchSchema>,
  ) {
    return this.service.updateSettings(actor, tenantId, body);
  }
  @Get('members')
  @ApiEndpoint({ operationId: 'listTenantMembers', status: 200, response: dto.memberListSchema })
  listTenantMembers(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Query({ schema: dto.memberQuerySchema }) query: z.infer<typeof dto.memberQuerySchema>,
  ) {
    return this.service.members(actor, tenantId, query);
  }
  @Post('members/:userId/role')
  @ApiEndpoint({ operationId: 'changeTenantMemberRole', status: 200, response: dto.memberSchema })
  changeTenantMemberRole(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams }) { tenantId, userId }: z.infer<typeof memberParams>,
    @Body({ schema: dto.roleSchema }) body: z.infer<typeof dto.roleSchema>,
  ) {
    return this.service.memberRole(actor, tenantId, userId, body.role);
  }
  @Post('members/:userId/disable')
  @ApiEndpoint({ operationId: 'disableTenantMember', status: 200, response: dto.memberSchema })
  disableTenantMember(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams }) { tenantId, userId }: z.infer<typeof memberParams>,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'disable', body.confirmUnassign);
  }
  @Post('members/:userId/restore')
  @ApiEndpoint({ operationId: 'restoreTenantMember', status: 200, response: dto.memberSchema })
  restoreTenantMember(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams }) { tenantId, userId }: z.infer<typeof memberParams>,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'restore', body.confirmUnassign);
  }
  @Post('members/:userId/remove')
  @ApiEndpoint({ operationId: 'removeTenantMember', status: 200, response: dto.memberSchema })
  removeTenantMember(
    @CurrentActor() actor: Actor,
    @Param({ schema: memberParams }) { tenantId, userId }: z.infer<typeof memberParams>,
    @Body({ schema: dto.memberActionSchema }) body: z.infer<typeof dto.memberActionSchema>,
  ) {
    return this.service.memberAction(actor, tenantId, userId, 'remove', body.confirmUnassign);
  }
  @Post('owner-transfer')
  @ApiEndpoint({ operationId: 'transferTenantOwner', status: 200, response: dto.tenantSchema })
  transferTenantOwner(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.transferSchema }) body: z.infer<typeof dto.transferSchema>,
  ) {
    return this.service.transferOwner(actor, tenantId, body.targetUserId, body.version);
  }
  @Get('invitations')
  @ApiEndpoint({
    operationId: 'listTenantInvitations',
    status: 200,
    response: dto.invitationListSchema,
  })
  listTenantInvitations(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Query({ schema: dto.invitationQuerySchema }) query: z.infer<typeof dto.invitationQuerySchema>,
  ) {
    return this.service.invitations(actor, tenantId, query);
  }
  @Post('invitations')
  @ApiEndpoint({
    operationId: 'createTenantInvitation',
    status: 200,
    response: dto.invitationResponseSchema,
  })
  createTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: dto.uuidSchema }) tenantId: string,
    @Body({ schema: dto.inviteSchema }) body: z.infer<typeof dto.inviteSchema>,
  ) {
    return this.service.createInvitation(actor, tenantId, body.email);
  }
  @Post('invitations/:id/revoke')
  @ApiEndpoint({
    operationId: 'revokeTenantInvitation',
    status: 200,
    response: dto.invitationListItemSchema,
  })
  revokeTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) { tenantId, id }: z.infer<typeof itemParams>,
    @Body({ schema: dto.emptySchema }) _body: z.infer<typeof dto.emptySchema>,
  ) {
    return this.service.invitationAction(actor, tenantId, id, 'revoke');
  }
  @Post('invitations/:id/regenerate')
  @ApiEndpoint({
    operationId: 'regenerateTenantInvitation',
    status: 200,
    response: dto.invitationResponseSchema,
  })
  regenerateTenantInvitation(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams }) { tenantId, id }: z.infer<typeof itemParams>,
    @Body({ schema: dto.emptySchema }) _body: z.infer<typeof dto.emptySchema>,
  ) {
    return this.service.invitationAction(actor, tenantId, id, 'regenerate');
  }
}
