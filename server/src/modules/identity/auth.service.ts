import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_MS,
  JWT_ISSUER,
  JWT_AUDIENCE,
} from './auth.constants.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import type { Users } from '@prisma/client';
import { hash, verify, argon2id } from 'argon2';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Environment } from '../../config/environment.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { normalizeIdentifier } from './dto/auth.dto.js';
import type { Registration, Login } from './dto/auth.dto.js';
import type { Actor } from './actor.js';

const claimsSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  tokenVersion: z.number().int().nonnegative(),
  tenantId: z.uuid().nullable(),
});
const lockedUsersSchema = z.array(z.object({ id: z.string() })).length(1);
export const tokenHash = (value: string): string =>
  createHash('sha256').update(value).digest('hex');
export const userSummary = (
  user: Pick<Users, 'id' | 'email' | 'username' | 'displayName' | 'platformRole'>,
) => ({
  id: user.id,
  email: user.email,
  username: user.username,
  displayName: user.displayName,
  platformRole: user.platformRole,
});
const invalidCredentials = () =>
  new BusinessError(401, commonErrorCodes.AUTH_REQUIRED, 'Invalid username or password.');

@Injectable()
export class AuthService {
  private hashesInFlight = 0;
  private readonly dummyHash = hash(randomBytes(32), { type: argon2id });
  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  private async hashSlot<T>(operation: () => Promise<T>): Promise<T> {
    if (this.hashesInFlight >= 2) throw new BusinessError(429, commonErrorCodes.RATE_LIMITED);
    this.hashesInFlight++;
    try {
      return await operation();
    } finally {
      this.hashesInFlight--;
    }
  }

  hashPassword(password: string): Promise<string> {
    return this.hashSlot(() => hash(password, { type: argon2id }));
  }

  private verifyPassword(encoded: string, password: string): Promise<boolean> {
    return this.hashSlot(() => verify(encoded, password).catch(() => false));
  }

  private secret(): string {
    const secret = this.config.get('JWT_ACCESS_SECRET', { infer: true });
    if (!secret)
      throw new BusinessError(
        503,
        commonErrorCodes.DEPENDENCY_UNAVAILABLE,
        'Authentication is not configured.',
      );
    return secret;
  }

  async lockUser(tx: Prisma.TransactionClient, userId: string): Promise<Users> {
    lockedUsersSchema.parse(await tx.$queryRaw`SELECT id FROM users WHERE id=${userId} FOR UPDATE`);
    const user = await tx.users.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'active')
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return user;
  }

  private async issue(
    tx: Prisma.TransactionClient,
    user: Users,
    familyId: string,
    tenantId: string | null,
  ) {
    const refreshToken = randomBytes(32).toString('base64url');
    const token = await tx.refreshTokens.create({
      data: {
        id: newId(),
        userId: user.id,
        tokenHash: tokenHash(refreshToken),
        familyId,
        userTokenVersion: user.tokenVersion,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, sid: familyId, tokenVersion: user.tokenVersion, tenantId },
      {
        secret: this.secret(),
        algorithm: 'HS256',
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    );
    return { refreshToken, tokenId: token.id, accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
  }

  async tenants(userId: string, tx: Prisma.TransactionClient = this.db) {
    const memberships = await tx.tenantMembers.findMany({
      where: { userId, status: { not: 'removed' } },
      include: { tenantIdRelation: true },
      orderBy: { joinedAt: 'asc' },
    });
    return memberships.map((member) => ({
      id: member.tenantId,
      name: member.tenantIdRelation.name,
      status: member.tenantIdRelation.status,
      role: member.role,
      membershipStatus: member.status,
      version: member.tenantIdRelation.version,
    }));
  }

  private async scope(tx: Prisma.TransactionClient, userId: string, tenantId: string | null) {
    if (!tenantId) return null;
    const membership = await tx.tenantMembers.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      include: { tenantIdRelation: true },
    });
    return membership?.status === 'active' && membership.tenantIdRelation.status === 'active'
      ? tenantId
      : null;
  }

  async register(input: Registration) {
    this.secret();
    const passwordHash = await this.hashPassword(input.password);
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.users.create({
          data: {
            id: newId(),
            email: input.email,
            username: input.username,
            displayName: input.displayName,
            passwordHash,
          },
        });
        await writeAudit(tx, {
          actorUserId: user.id,
          action: 'account.register',
          objectType: 'user',
          objectId: user.id,
        });
        return userSummary(user);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new BusinessError(409, 'ACCOUNT_EXISTS', 'Account identifier is already registered.');
      throw error;
    }
  }

  async login(input: Login, ip: string) {
    this.secret();
    const identifier = normalizeIdentifier(input.identifier);
    const windowStart = new Date(Math.floor(Date.now() / 600000) * 600000);
    const limits = [
      { scope: 'identity', keyHash: tokenHash('identity:' + identifier), maximum: 10 },
      { scope: 'ip', keyHash: tokenHash('ip:' + ip), maximum: 100 },
    ];
    for (const limit of limits) {
      const counter = await this.db.authRateLimits.findUnique({
        where: { keyHash_windowStart: { keyHash: limit.keyHash, windowStart } },
      });
      if (counter && counter.failureCount >= limit.maximum)
        throw new BusinessError(429, commonErrorCodes.RATE_LIMITED);
    }
    const user = await this.db.users.findUnique({
      where: identifier.includes('@') ? { email: identifier } : { username: identifier },
    });
    const matched = await this.verifyPassword(
      user?.passwordHash ?? (await this.dummyHash),
      input.password,
    );
    if (!matched || !user || user.status !== 'active') {
      await this.db.$transaction(async (tx) => {
        for (const limit of limits)
          await tx.authRateLimits.upsert({
            where: { keyHash_windowStart: { keyHash: limit.keyHash, windowStart } },
            create: {
              keyHash: limit.keyHash,
              windowStart,
              scope: limit.scope,
              failureCount: 1,
              expiresAt: new Date(windowStart.getTime() + 1200000),
            },
            update: { failureCount: { increment: 1 } },
          });
        await writeAudit(tx, {
          actorUserId: user?.id,
          action: 'account.login',
          objectType: 'user',
          result: 'failure',
        });
      });
      throw invalidCredentials();
    }
    return this.db.$transaction(async (tx) => {
      const current = await this.lockUser(tx, user.id);
      // Password was checked outside the lock; reject a concurrent change/reset.
      if (current.passwordHash !== user.passwordHash) throw invalidCredentials();
      const issued = await this.issue(tx, current, newId(), null);
      await tx.users.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
      await writeAudit(tx, {
        actorUserId: user.id,
        action: 'account.login',
        objectType: 'user',
        objectId: user.id,
      });
      return {
        refreshToken: issued.refreshToken,
        response: {
          accessToken: issued.accessToken,
          expiresIn: issued.expiresIn,
          user: userSummary(current),
          tenants: await this.tenants(user.id, tx),
        },
      };
    });
  }

  // The caller must verify current account/session and destination membership in its transaction.
  async issueAccess(actor: Actor, tenantId: string | null) {
    const accessToken = await this.jwt.signAsync(
      { sub: actor.userId, sid: actor.sessionId, tokenVersion: actor.tokenVersion, tenantId },
      {
        secret: this.secret(),
        algorithm: 'HS256',
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    );
    return { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS };
  }

  async authenticate(token: string): Promise<Actor> {
    const secret = this.secret();
    let claims: z.infer<typeof claimsSchema>;
    try {
      const payload: unknown = await this.jwt.verifyAsync(token, {
        secret,
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });
      claims = claimsSchema.parse(payload);
    } catch {
      throw new BusinessError(401, 'AUTH_EXPIRED');
    }
    const [user] = z
      .array(
        z.object({
          id: z.string(),
          status: z.string(),
          tokenVersion: z
            .union([z.number(), z.bigint()])
            .transform(Number)
            .pipe(z.number().int().nonnegative()),
          platformRole: z.string(),
          sessionActive: z.union([z.boolean(), z.number(), z.bigint()]).transform(Boolean),
        }),
      )
      .parse(
        await this.db.$queryRaw`
      SELECT u.id,u.status,u.token_version AS tokenVersion,u.platform_role AS platformRole,
        EXISTS(SELECT 1 FROM refresh_tokens s WHERE s.user_id=u.id AND s.family_id=${claims.sid}
          AND s.revoked_at IS NULL AND s.expires_at>${new Date()}) AS sessionActive
      FROM users u WHERE u.id=${claims.sub}`,
      );
    if (
      !user ||
      user.status !== 'active' ||
      user.tokenVersion !== claims.tokenVersion ||
      !user.sessionActive
    )
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return {
      userId: user.id,
      sessionId: claims.sid,
      tokenVersion: claims.tokenVersion,
      tenantId: claims.tenantId,
      platformRole: user.platformRole,
    };
  }

  async refresh(raw: string | undefined, tenantId: string | null) {
    if (!raw || raw.length > 256) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const initial = await this.db.refreshTokens.findUnique({
      where: { tokenHash: tokenHash(raw) },
    });
    if (!initial) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    const result = await this.db.$transaction(async (tx) => {
      const user = await this.lockUser(tx, initial.userId);
      const token = await tx.refreshTokens.findUnique({ where: { id: initial.id } });
      if (
        !token ||
        token.revokedAt ||
        token.expiresAt <= new Date() ||
        token.userTokenVersion !== user.tokenVersion
      ) {
        await tx.refreshTokens.updateMany({
          where: { userId: user.id, familyId: initial.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return null; // Commit revocation before reporting replay; do not roll it back by throwing here.
      }
      const scope = await this.scope(tx, user.id, tenantId);
      const issued = await this.issue(tx, user, token.familyId, scope);
      await tx.refreshTokens.update({
        where: { id: token.id },
        data: { revokedAt: new Date(), replacedById: issued.tokenId },
      });
      return {
        refreshToken: issued.refreshToken,
        response: {
          accessToken: issued.accessToken,
          expiresIn: issued.expiresIn,
          user: userSummary(user),
          tenants: await this.tenants(user.id, tx),
          ...(tenantId && !scope ? { tenantUnavailable: true } : {}),
        },
      };
    });
    if (!result) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return result;
  }

  async logout(raw: string | undefined): Promise<void> {
    if (!raw || raw.length > 256) return;
    const token = await this.db.refreshTokens.findUnique({ where: { tokenHash: tokenHash(raw) } });
    if (!token) return;
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${token.userId} FOR UPDATE`;
      const revoked = await tx.refreshTokens.updateMany({
        where: { userId: token.userId, familyId: token.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count > 0)
        await writeAudit(tx, {
          actorUserId: token.userId,
          action: 'account.logout',
          objectType: 'session',
          objectId: token.familyId,
        });
    });
  }

  async changePassword(actor: Actor, currentPassword: string, newPassword: string) {
    const initial = await this.db.users.findUnique({ where: { id: actor.userId } });
    if (!initial || !(await this.verifyPassword(initial.passwordHash, currentPassword)))
      throw invalidCredentials();
    const passwordHash = await this.hashPassword(newPassword);
    return this.db.$transaction(async (tx) => {
      const current = await this.lockUser(tx, actor.userId);
      const session = await tx.refreshTokens.findFirst({
        where: {
          userId: actor.userId,
          familyId: actor.sessionId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      if (
        !session ||
        current.tokenVersion !== actor.tokenVersion ||
        current.passwordHash !== initial.passwordHash
      )
        throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
      const user = await tx.users.update({
        where: { id: actor.userId },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      await tx.refreshTokens.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetTokens.updateMany({
        where: { userId: user.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const issued = await this.issue(
        tx,
        user,
        newId(),
        await this.scope(tx, user.id, actor.tenantId),
      );
      await writeAudit(tx, {
        actorUserId: user.id,
        action: 'account.change_password',
        objectType: 'user',
        objectId: user.id,
      });
      return {
        refreshToken: issued.refreshToken,
        response: {
          accessToken: issued.accessToken,
          expiresIn: issued.expiresIn,
          user: userSummary(user),
          tenants: await this.tenants(user.id, tx),
        },
      };
    });
  }
}
