import { ApiEndpoint } from '../../common/decorators/api-endpoint.js';
import { uuidPathSchema } from '../../common/dto/project-params.dto.js';
import { ApiIdempotencyHeader } from '../../common/decorators/api-idempotency-header.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { CommentsService } from './comments.service.js';
import * as dto from './dto/comments.dto.js';
const scopeParams = z.strictObject({ tenantId: uuidPathSchema, projectId: uuidPathSchema });
const itemParams = scopeParams.extend({ id: uuidPathSchema });

@ApiTags('comments')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiEndpoint({ operationId: 'listComments', status: 200, response: dto.commentsResponse })
  list(
    @CurrentActor() actor: Actor,
    @Param({ schema: scopeParams }) { tenantId: tid, projectId: pid }: z.infer<typeof scopeParams>,
    @Query({ schema: dto.commentsQuery }) query: z.infer<typeof dto.commentsQuery>,
  ) {
    return this.comments.list(actor, tid, pid, query);
  }
  @Post()
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'createComment', status: 200, response: dto.commentResponse })
  create(
    @CurrentActor() actor: Actor,
    @Param({ schema: scopeParams }) { tenantId: tid, projectId: pid }: z.infer<typeof scopeParams>,
    @Body({ schema: dto.commentCreate }) input: z.infer<typeof dto.commentCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.comments.create(actor, tid, pid, input, key);
  }
  @Patch(':id')
  @ApiEndpoint({ operationId: 'editComment', status: 200, response: dto.commentResponse })
  patch(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams })
    { tenantId: tid, projectId: pid, id }: z.infer<typeof itemParams>,
    @Body({ schema: dto.commentPatch }) input: z.infer<typeof dto.commentPatch>,
  ) {
    return this.comments.patch(actor, tid, pid, id, input);
  }
  @Delete(':id')
  @ApiIdempotencyHeader()
  @ApiEndpoint({ operationId: 'deleteComment', status: 204 })
  delete(
    @CurrentActor() actor: Actor,
    @Param({ schema: itemParams })
    { tenantId: tid, projectId: pid, id }: z.infer<typeof itemParams>,
    @Query({ schema: dto.commentDelete }) query: z.infer<typeof dto.commentDelete>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.comments.delete(actor, tid, pid, id, query.version, key);
  }
}
