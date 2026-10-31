import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidV7PathSchema } from '../../common/dto/project-params.dto.js';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
  @ApiEndpoint({ operationId: 'listPlatformAuditLogs', status: 200, response: auditResponseSchema })
  platform(
    @CurrentActor() actor: Actor,
    @Query({ schema: auditQuerySchema }) q: z.infer<typeof auditQuerySchema>,
  ) {
    return this.audit.list(actor, null, q);
  }
  @Get('tenants/:tenantId/audit-logs')
  @ApiEndpoint({ operationId: 'listTenantAuditLogs', status: 200, response: auditResponseSchema })
  tenant(
    @CurrentActor() actor: Actor,
    @Param('tenantId', { schema: uuidV7PathSchema }) tid: string,
    @Query({ schema: auditQuerySchema }) q: z.infer<typeof auditQuerySchema>,
  ) {
    return this.audit.list(actor, tid, q);
  }
}
