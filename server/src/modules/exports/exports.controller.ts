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
import { ExportsService } from './exports.service.js';
import { taskExportQuery, requirementExportQuery, timeExportQuery } from './dto/exports.dto.js';
const uuid = new ParseUUIDPipe({ version: '7' });
const csv = {
  status: 200,
  description:
    'UTF-8 CSV; limit is batch size. Live batches, maximum 5 MiB; midstream error or permission loss terminates transmission.',
  content: { 'text/csv': { schema: { type: 'string' as const, format: 'binary' } } },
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
  @Get('tasks.csv')
  @ApiOperation({ operationId: 'exportTasksCsv' })
  @ApiResponse(csv)
  async tasks(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: taskExportQuery }) query: z.infer<typeof taskExportQuery>,
  ) {
    return new StreamableFile(await this.exports.open(actor, tid, pid, { kind: 'tasks', query }), {
      type: 'text/csv; charset=utf-8',
      disposition: 'attachment; filename="tasks.csv"',
    });
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('requirements.csv')
  @ApiOperation({ operationId: 'exportRequirementsCsv' })
  @ApiResponse(csv)
  async requirements(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: requirementExportQuery }) query: z.infer<typeof requirementExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'requirements', query }),
      { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="requirements.csv"' },
    );
  }
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('X-Export-Max-Bytes', '5242880')
  @Header('X-Export-Consistency', 'live-batched')
  @Get('time-entries.csv')
  @ApiOperation({ operationId: 'exportTimeEntriesCsv' })
  @ApiResponse(csv)
  async time(
    @CurrentActor() actor: Actor,
    @Param('tenantId', uuid) tid: string,
    @Param('projectId', uuid) pid: string,
    @Query({ schema: timeExportQuery }) query: z.infer<typeof timeExportQuery>,
  ) {
    return new StreamableFile(
      await this.exports.open(actor, tid, pid, { kind: 'time-entries', query }),
      { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="time-entries.csv"' },
    );
  }
}
