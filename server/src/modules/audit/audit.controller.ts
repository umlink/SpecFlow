import { Controller, Get, Param, ParseUUIDPipe, Query, SerializeOptions } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { AuditService } from './audit.service.js';
import { auditQuerySchema, auditResponseSchema } from './dto/audit.dto.js';
@ApiTags('audit')
@ApiBearerAuth()
@ApiErrors()
@Controller()
export class AuditController {
  constructor(private readonly audit: AuditService) {}
  @Get('platform/audit-logs')
  @ApiOperation({ operationId: 'listPlatformAuditLogs' })
  @ApiResponse({ status: 200, standardSchema: auditResponseSchema })
  @SerializeOptions({ schema: auditResponseSchema })
  platform(
    @CurrentActor() actor: Actor,
    @Query({ schema: auditQuerySchema }) q: z.infer<typeof auditQuerySchema>,
  ) {
    return this.audit.list(actor, null, q);
  }
  @Get('tenants/:tenantId/audit-logs')
  @ApiOperation({ operationId: 'listTenantAuditLogs' })
  @ApiResponse({ status: 200, standardSchema: auditResponseSchema })
  @SerializeOptions({ schema: auditResponseSchema })
  tenant(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe({ version: '7' })) tid: string,
    @Query({ schema: auditQuerySchema }) q: z.infer<typeof auditQuerySchema>,
  ) {
    return this.audit.list(actor, tid, q);
  }
}
