import { Controller, Get, Query, SerializeOptions } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemSchema } from '../../common/dto/problem.dto.js';
import { healthQuerySchema, healthResponseSchema } from './dto/health.dto.js';
import type { HealthQuery, HealthResponse } from './dto/health.dto.js';

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get('live')
  @ApiOperation({ operationId: 'getLiveness', summary: 'Process liveness only' })
  @ApiResponse({
    status: 400,
    description: 'Invalid query parameters',
    standardSchema: problemSchema,
  })
  @ApiResponse({ status: 500, description: 'Internal error', standardSchema: problemSchema })
  @ApiResponse({ status: 200, standardSchema: healthResponseSchema })
  @SerializeOptions({ schema: healthResponseSchema })
  getLiveness(@Query({ schema: healthQuerySchema }) _query: HealthQuery): HealthResponse {
    return { status: 'ok' };
  }
}
