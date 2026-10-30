import {
  Controller,
  Header,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { XLSX_MIME } from './xlsx.js';
import { ExportsService } from './exports.service.js';
import { taskExportQuery, requirementExportQuery, timeExportQuery } from './dto/exports.dto.js';
const uuid = new ParseUUIDPipe({ version: '7' });
const excel = {
  status: 200,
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
  @Header('X-Export-Consistency', 'live-batched')
  @Get('tasks.xlsx')
  @ApiOperation({ operationId: 'exportTasksExcel' })
  @ApiResponse(excel)
  async tasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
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
  @ApiOperation({ operationId: 'exportRequirementsExcel' })
  @ApiResponse(excel)
  async requirements(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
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
  @ApiOperation({ operationId: 'exportTimeEntriesExcel' })
  @ApiResponse(excel)
  async time(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: timeExportQuery }) query: z.infer<typeof timeExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'time-entries', query }),
      { type: XLSX_MIME, disposition: 'attachment; filename="time-entries.xlsx"' },
    );
  }
}
