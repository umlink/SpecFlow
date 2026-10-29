import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { readinessResponseSchema } from './dto/health.dto.js';
import { Public } from '../identity/public.js';
import { RawResponse } from '../../common/decorators/raw-response.js';
import { Controller, Get, Query, SerializeOptions } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { problemSchema } from '../../common/dto/problem.dto.js';
import { healthQuerySchema, healthResponseSchema } from './dto/health.dto.js';
import type { HealthQuery, HealthResponse } from './dto/health.dto.js';

@ApiTags('health')
@Public()
@RawResponse()
@Controller('health')
export class HealthController {
  constructor(private readonly database: PrismaService) {}
  @Get('ready')
  @ApiOperation({
    operationId: 'getReadiness',
    summary: 'MySQL readiness; optional external services are not probed',
  })
  @ApiResponse({ status: 200, standardSchema: readinessResponseSchema })
  @ApiResponse({ status: 400, standardSchema: problemSchema })
  @ApiResponse({ status: 503, standardSchema: problemSchema })
  @SerializeOptions({ schema: readinessResponseSchema })
  async getReadiness(@Query({ schema: healthQuerySchema }) _query: HealthQuery) {
    try {
      await this.database.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(1000) */ 1 AS ready`;
    } catch {
      throw new BusinessError(
        503,
        commonErrorCodes.DEPENDENCY_UNAVAILABLE,
        'Database is not ready.',
      );
    }
    return { status: 'ok' as const, database: 'ok' as const };
  }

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
