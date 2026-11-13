import type { FastifyRequest } from 'fastify';
import {
  Controller,
  Get,
  Header,
  Headers,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import { ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { projectItemParams } from '../../common/dto/project-params.dto.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import * as dto from './dto/testing-import.dto.js';
import { TestingImportService } from './testing-import.service.js';

const templateResponse = {
  content: {
    'application/octet-stream': { schema: { type: 'string' as const, format: 'binary' } },
  },
};

@ApiBearerAuth()
@ApiTags('testing')
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId')
export class TestingImportController {
  constructor(private readonly imports: TestingImportService) {}

  @Post('requirements/:id/test-case-imports')
  @ApiEndpoint({
    operationId: 'importTestCases',
    status: 200,
    response: dto.testCaseImportResponse,
  })
  @ApiConsumes('multipart/form-data')
  @ApiIdempotencyHeader()
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      additionalProperties: false,
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  async import(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.testCaseImportQuery }) query: z.infer<typeof dto.testCaseImportQuery>,
    @Headers('idempotency-key') key: string,
    @Req() request: FastifyRequest,
  ) {
    if (!request.isMultipart()) throw new BusinessError(400, 'INVALID_MULTIPART');
    return this.imports.import(actor, tenantId, projectId, id, query.format, request.parts(), key);
  }

  @Get('requirements/:id/test-case-import-template')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiRawEndpoint({
    operationId: 'downloadTestCaseImportTemplate',
    status: 200,
    response: templateResponse,
  })
  async template(
    @CurrentActor() actor: Actor,
    @Param({ schema: projectItemParams })
    { tenantId, projectId, id }: z.infer<typeof projectItemParams>,
    @Query({ schema: dto.testCaseImportQuery }) query: z.infer<typeof dto.testCaseImportQuery>,
  ) {
    const data = await this.imports.template(actor, tenantId, projectId, id, query.format);
    const xlsx = query.format === 'xlsx';
    return new StreamableFile(data, {
      type: xlsx
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/vnd.xmind.workbook',
      disposition: `attachment; filename="test-case-import-template.${query.format}"`,
    });
  }
}
