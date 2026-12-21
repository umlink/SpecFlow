import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { DeveloperTokensService } from './developer-tokens.service.js';

const audience = 'aiflow-developer';
const issuer = 'aiflow';
const claimsSchema = z.object({
  sub: z.uuid(),
  tenantId: z.uuid(),
  patId: z.uuid(),
  tokenVersion: z.number().int(),
  purpose: z.literal('developer'),
  exp: z.number().int(),
});
@Injectable()
export class DeveloperSessionService {
  constructor(
    private readonly tokens: DeveloperTokensService,
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}
  private secret() {
    const secret = this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret) throw new BusinessError(503, 'DEPENDENCY_UNAVAILABLE');
    return secret;
  }
  async exchange(header: string | undefined) {
    const actor = await this.tokens.authenticate(header);
    const parent = await this.db.personalAccessTokens.findUnique({
      where: { id: actor.personalTokenId },
    });
    if (!parent) throw new BusinessError(401, 'AUTH_REQUIRED');
    const now = Math.floor(Date.now() / 1000);
    const exp = Math.min(now + 900, Math.floor(parent.expiresAt.getTime() / 1000));
    if (exp <= now) throw new BusinessError(401, 'AUTH_REQUIRED');
    const accessToken = await this.jwt.signAsync(
      {
        sub: actor.userId,
        tenantId: actor.tenantId,
        patId: parent.id,
        tokenVersion: actor.tokenVersion,
        purpose: 'developer',
        exp,
      },
      { secret: this.secret(), algorithm: 'HS256', issuer, audience },
    );
    // A concurrently revoked credential may not become a usable login.
    await this.access.tenant(actor, parent.tenantId);
    return {
      accessToken,
      tokenType: 'Bearer' as const,
      expiresIn: exp - now,
      expiresAt: new Date(exp * 1000).toISOString(),
      userId: actor.userId,
      tenantId: parent.tenantId,
      personalTokenId: parent.id,
      capabilities: ['requirementSync', 'taskContextSync', 'taskStatusScopes'],
    };
  }
  async authenticate(header: string | undefined): Promise<Actor> {
    if (!header?.startsWith('Bearer ')) throw new BusinessError(401, 'AUTH_REQUIRED');
    let claims: z.infer<typeof claimsSchema>;
    try {
      const value: unknown = await this.jwt.verifyAsync(header.slice(7), {
        secret: this.secret(),
        algorithms: ['HS256'],
        issuer,
        audience,
        // Inspect expiration only after signature and purpose validation. Only an
        // otherwise valid developer token gets the refreshable expiration code.
        ignoreExpiration: true,
      });
      claims = claimsSchema.parse(value);
    } catch {
      throw new BusinessError(401, 'AUTH_REQUIRED');
    }
    const user = await this.db.users.findUnique({
      where: { id: claims.sub },
      select: { platformRole: true },
    });
    if (!user) throw new BusinessError(401, 'AUTH_REQUIRED');
    const actor: Actor = {
      userId: claims.sub,
      tenantId: claims.tenantId,
      personalTokenId: claims.patId,
      sessionId: claims.patId,
      tokenVersion: claims.tokenVersion,
      platformRole: user.platformRole,
    };
    await this.access.tenant(actor, claims.tenantId);
    if (claims.exp <= Math.floor(Date.now() / 1000)) throw new BusinessError(401, 'AUTH_EXPIRED');
    return actor;
  }
}
