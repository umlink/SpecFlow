import { ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectScopeParams } from '../../common/dto/project-params.dto.js';
import { Controller, Header, Get, Param, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { XLSX_MIME } from './xlsx.js';
import { ExportsService } from './exports.service.js';
import {
  taskExportQuery,
  requirementExportQuery,
  timeExportQuery,
  defectExportQuery,
  testCaseExportQuery,
} from './dto/exports.dto.js';

const excel = {
  description:
    'Excel workbook; limit is batch size. Live batches, maximum 5 MiB source cells and XLSX file; errors or permission loss abort the download.',
  content: { [XLSX_MIME]: { schema: { type: 'string' as const, format: 'binary' } } },
};
@ApiTags('exports')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/exports')
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Get('test-cases.xmind')
  @ApiRawEndpoint({
    operationId: 'exportTestCasesXmind',
    status: 200,
    response: {
      description: 'XMind workbook; all matching cases across live batches, maximum 5 MiB.',
      content: {
        'application/octet-stream': { schema: { type: 'string' as const, format: 'binary' } },
      },
    },
  })
  async testCasesXmind(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId, projectId }: z.infer<typeof projectScopeParams>,
    @Query({ schema: testCaseExportQuery }) query: z.infer<typeof testCaseExportQuery>,
  ) {
    return new StreamableFile(await this.exports.openXmind(actor, tenantId, projectId, query), {
      type: 'application/octet-stream',
      disposition: 'attachment; filename="test-cases.xmind"',
    });
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('test-cases.xlsx')
  @ApiRawEndpoint({ operationId: 'exportTestCasesExcel', status: 200, response: excel })
  async testCases(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: testCaseExportQuery }) query: z.infer<typeof testCaseExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'test-cases', query }),
      { type: XLSX_MIME, disposition: 'attachment; filename="test-cases.xlsx"' },
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('tasks.xlsx')
  @ApiRawEndpoint({ operationId: 'exportTasksExcel', status: 200, response: excel })
  async tasks(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: taskExportQuery }) query: z.infer<typeof taskExportQuery>,
  ) {
    return new StreamableFile(await this.exports.open(actor, tid, pid, { kind: 'tasks', query }), {
      type: XLSX_MIME,
      disposition: 'attachment; filename="tasks.xlsx"',
    });
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('requirements.xlsx')
  @ApiRawEndpoint({ operationId: 'exportRequirementsExcel', status: 200, response: excel })
  async requirements(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: requirementExportQuery }) query: z.infer<typeof requirementExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'requirements', query }),
      { type: XLSX_MIME, disposition: 'attachment; filename="requirements.xlsx"' },
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('time-entries.xlsx')
  @ApiRawEndpoint({ operationId: 'exportTimeEntriesExcel', status: 200, response: excel })
  async time(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: timeExportQuery }) query: z.infer<typeof timeExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'time-entries', query }),
      { type: XLSX_MIME, disposition: 'attachment; filename="time-entries.xlsx"' },
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('defects.xlsx')
  @ApiRawEndpoint({ operationId: 'exportDefectsExcel', status: 200, response: excel })
  async defects(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectScopeParams })
    { tenantId: tid, projectId: pid }: z.infer<typeof projectScopeParams>,
    @Query({ schema: defectExportQuery }) query: z.infer<typeof defectExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'defects', query }),
      {
        type: XLSX_MIME,
        disposition: 'attachment; filename="defects.xlsx"',
      },
    );
  }
}
