import { Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { PersonalAccessTokens } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { tokenCreate, tokenQuery } from './developer-access.dto.js';

const view = (row: PersonalAccessTokens) => ({
  id: row.id,
  tenantId: row.tenantId,
  name: row.name,
  prefix: row.tokenPrefix,
  /** Null for tokens created before the value was kept; those must be recreated to be readable. */
  token: row.tokenValue,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
  revokedAt: row.revokedAt?.toISOString() ?? null,
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  allowTestExecution: row.allowTestExecution,
});
@Injectable()
export class DeveloperTokensService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  async list(actor: Actor, tenantId: string, query: z.infer<typeof tokenQuery>) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const setting = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } });
      const where = {
        tenantId,
        userId: actor.userId,
        scope: 'developer',
        revokedAt: null,
        expiresAt: { gt: new Date() },
      };
      const [items, total] = await Promise.all([
        tx.personalAccessTokens.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: query.offset,
          take: query.limit,
        }),
        tx.personalAccessTokens.count({ where }),
      ]);
      return { enabled: setting.developerAccessEnabled, items: items.map(view), total, ...query };
    });
  }
  async create(actor: Actor, tenantId: string, input: z.infer<typeof tokenCreate>) {
    return this.db.$transaction(
      async (tx) => {
        await this.access.tenant(actor, tenantId, { tx, exclusiveMember: true });
        await tx.$queryRaw`SELECT tenant_id FROM tenant_settings WHERE tenant_id=${tenantId} FOR SHARE`;
        const settings = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } });
        if (!settings.developerAccessEnabled)
          throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Developer access is disabled.');
        // The member lock serializes this quota. ReadCommitted observes the
        // previous creator after waiting without locking empty token-index gaps.
        const existing = await tx.personalAccessTokens.count({
          where: {
            tenantId,
            userId: actor.userId,
            scope: 'developer',
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
        });
        if (existing)
          throw new BusinessError(
            409,
            commonErrorCodes.STATE_CONFLICT,
            '当前组织最多保留一个有效 Token，请先删除后再创建。',
          );
        const token = 'afp_' + randomBytes(32).toString('base64url');
        const row = await tx.personalAccessTokens.create({
          data: {
            id: newId(),
            userId: actor.userId,
            tenantId,
            name: input.name,
            tokenHash: createHash('sha256').update(token).digest('hex'),
            tokenValue: token,
            tokenPrefix: token.slice(0, 12),
            userTokenVersion: actor.tokenVersion,
            allowTestExecution: input.allowTestExecution ?? false,
            expiresAt: new Date(Date.now() + 30 * 86400000),
          },
        });
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'developer_token.create',
          objectType: 'personal_access_token',
          objectId: row.id,
        });
        return { token, item: view(row) };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
  async revoke(actor: Actor, tenantId: string, id: string) {
    await this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, exclusiveMember: true });
      const changed = await tx.personalAccessTokens.updateMany({
        where: { id, tenantId, userId: actor.userId, revokedAt: null },
        data: { revokedAt: new Date(), tokenValue: null },
      });
      if (changed.count)
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'developer_token.revoke',
          objectType: 'personal_access_token',
          objectId: id,
        });
    });
  }
  async authenticate(header: string | undefined): Promise<Actor> {
    if (!header || !/^Bearer afp_[A-Za-z0-9_-]{43}$/.test(header))
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const tokenHash = createHash('sha256').update(header.slice(7)).digest('hex');
    const row = await this.db.personalAccessTokens.findUnique({ where: { tokenHash } });
    if (!row) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const user = await this.db.users.findUnique({
      where: { id: row.userId },
      select: { platformRole: true },
    });
    if (!user) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const actor: Actor = {
      userId: row.userId,
      tenantId: row.tenantId,
      sessionId: row.id,
      personalTokenId: row.id,
      tokenVersion: row.userTokenVersion,
      platformRole: user.platformRole,
    };
    await this.access.tenant(actor, row.tenantId);
    await this.db.personalAccessTokens.updateMany({
      where: { id: row.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { lastUsedAt: new Date() },
    });
    return actor;
  }
}
