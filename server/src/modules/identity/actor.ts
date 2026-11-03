import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { createParamDecorator } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { BusinessError } from '../../common/errors/business-error.js';

export interface Actor {
  userId: string;
  sessionId: string;
  personalTokenId?: string; // Set by a live PAT verifier (MCP or developer REST), never web JWT claims.
  tokenVersion: number;
  tenantId: string | null;
  platformRole: string; // From current DB state, never an old JWT role.
}

declare module 'fastify' {
  interface FastifyRequest {
    actor?: Actor;
  }
}

export const CurrentActor = createParamDecorator(
  (_value: unknown, context: ExecutionContext): Actor => {
    const actor = context.switchToHttp().getRequest<FastifyRequest>().actor;
    if (!actor) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return actor;
  },
);
