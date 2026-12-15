import { archiveExtension } from '../attachments/prototype-format.js';
import {
  Body,
  Controller,
  Header,
  Headers,
  Post,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { ApiEndpoint, ApiRawEndpoint } from '../../common/decorators/api-endpoint.js';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { Public } from '../identity/public.js';
import {
  sourceHistoryResponse,
  sourceSnapshotResponse,
} from '../requirements/dto/requirement-changes.dto.js';
import { prototypeSemantics } from '../requirements/prototype-semantics.js';
import { DeveloperRestGuard } from './developer-rest.guard.js';
import { DeveloperSessionService } from './developer-session.service.js';
import {
  DeveloperSourcesService,
  resourceInput,
  sourceTarget,
  historyInput,
  resourceTextResponse,
} from './developer-sources.service.js';

@ApiTags('developer-rest')
@ApiBearerAuth()
@ApiErrors()
@Public()
@UseGuards(DeveloperRestGuard)
@Controller('developer/requirements')
export class DeveloperSourcesController {
  constructor(
    private readonly sources: DeveloperSourcesService,
    private readonly sessions: DeveloperSessionService,
  ) {}

  @Post('sources/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementSources',
    status: 200,
    response: sourceSnapshotResponse,
  })
  snapshot(
    @CurrentActor() actor: Actor,
    @Body({ schema: sourceTarget }) input: z.infer<typeof sourceTarget>,
  ) {
    return this.sources.snapshot(actor, input);
  }

  @Post('changes/query')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementChanges',
    status: 200,
    response: sourceHistoryResponse,
  })
  history(
    @CurrentActor() actor: Actor,
    @Body({ schema: historyInput }) input: z.infer<typeof historyInput>,
  ) {
    return this.sources.history(actor, input);
  }

  @Post('resources/text')
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({
    operationId: 'developerRequirementResourceText',
    status: 200,
    response: resourceTextResponse,
  })
  async text(
    @CurrentActor() actor: Actor,
    @Headers('authorization') auth: string | undefined,
    @Body({ schema: resourceInput }) input: z.infer<typeof resourceInput>,
  ) {
    const result = await this.sources.content(actor, input, AbortSignal.timeout(30000), true);
    await this.sessions.authenticate(auth);
    const text =
      input.category === 'prototype' ? prototypeSemantics(result.content) : result.content;
    const value = {
      resourceId: input.resourceId,
      contentRevision: input.contentRevision,
      sha256: result.sha256,
      format:
        input.category === 'prototype' ? ('static_semantics' as const) : ('markdown' as const),
      text,
    };
    if (Buffer.byteLength(JSON.stringify(value)) > 1024 * 1024)
      throw new BusinessError(413, 'TOO_LARGE');
    return value;
  }

  @Post('resources/download')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiRawEndpoint({
    operationId: 'developerDownloadRequirementResource',
    status: 200,
    response: {
      headers: {
        'X-Content-Revision': { schema: { type: 'string' } },
        'X-Content-SHA256': { schema: { type: 'string' } },
      },
      content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
    },
  })
  async download(
    @CurrentActor() actor: Actor,
    @Headers('authorization') auth: string | undefined,
    @Body({ schema: resourceInput }) input: z.infer<typeof resourceInput>,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.sources.content(actor, input, AbortSignal.timeout(30000));
    await this.sessions.authenticate(auth);
    reply
      .header('X-Content-Revision', String(input.contentRevision))
      .header('X-Content-SHA256', result.sha256);
    const extension =
      archiveExtension(result.mimeType) ?? (input.category === 'prototype' ? 'html' : 'md');
    return new StreamableFile(result.bytes, {
      type: 'application/octet-stream',
      disposition: `attachment; filename="source.${extension}"`,
    });
  }
}
