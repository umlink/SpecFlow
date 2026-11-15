import { All, Controller, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { RawResponse } from '../../common/decorators/raw-response.js';
import { Public } from '../identity/public.js';

@ApiExcludeController()
@Controller('mcp')
export class McpController {
  @All()
  @Public()
  @RawResponse()
  handle(@Res() reply: FastifyReply) {
    return reply.code(410).header('Cache-Control', 'no-store').send({
      code: 'MCP_DISABLED',
      message: 'MCP service is disabled. Use the SpecFlow REST Skill.',
    });
  }
}
