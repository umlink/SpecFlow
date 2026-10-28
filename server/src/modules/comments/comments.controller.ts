import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  SerializeOptions,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiErrors } from '../../common/decorators/api-errors.js';
import { CurrentActor } from '../identity/actor.js';
import type { Actor } from '../identity/actor.js';
import { CommentsService } from './comments.service.js';
import * as dto from './dto/comments.dto.js';

@ApiTags('comments')
@ApiBearerAuth()
@ApiErrors()
@Controller('tenants/:tenantId/projects/:projectId/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ operationId: 'listComments' })
  @ApiResponse({ status: 200, standardSchema: dto.commentsResponse })
  @SerializeOptions({ schema: dto.commentsResponse })
  list(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tid: string,
    @Param('projectId', new ParseUUIDPipe()) pid: string,
    @Query({ schema: dto.commentsQuery }) query: z.infer<typeof dto.commentsQuery>,
  ) {
    return this.comments.list(actor, tid, pid, query);
  }
  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'createComment' })
  @ApiResponse({ status: 201, standardSchema: dto.commentResponse })
  @SerializeOptions({ schema: dto.commentResponse })
  create(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tid: string,
    @Param('projectId', new ParseUUIDPipe()) pid: string,
    @Body({ schema: dto.commentCreate }) input: z.infer<typeof dto.commentCreate>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.comments.create(actor, tid, pid, input, key);
  }
  @Patch(':id')
  @ApiOperation({ operationId: 'editComment' })
  @ApiResponse({ status: 200, standardSchema: dto.commentResponse })
  @SerializeOptions({ schema: dto.commentResponse })
  patch(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tid: string,
    @Param('projectId', new ParseUUIDPipe()) pid: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: dto.commentPatch }) input: z.infer<typeof dto.commentPatch>,
  ) {
    return this.comments.patch(actor, tid, pid, id, input);
  }
  @Delete(':id')
  @HttpCode(204)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', minLength: 1, maxLength: 64 },
  })
  @ApiOperation({ operationId: 'deleteComment' })
  @ApiResponse({ status: 204 })
  delete(
    @CurrentActor() actor: Actor,
    @Param('tenantId', new ParseUUIDPipe()) tid: string,
    @Param('projectId', new ParseUUIDPipe()) pid: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query({ schema: dto.commentDelete }) query: z.infer<typeof dto.commentDelete>,
    @Headers('idempotency-key') key: string,
  ) {
    return this.comments.delete(actor, tid, pid, id, query.version, key);
  }
}
