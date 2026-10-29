import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { Users } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Environment } from '../../config/environment.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { writeAudit } from '../../common/utils/audit.js';
import { newId } from '../../common/utils/id.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AuthService, tokenHash, userSummary } from '../identity/auth.service.js';
import type { Actor } from '../identity/actor.js';
import { normalizeIdentifier } from '../identity/dto/auth.dto.js';
import { platformInitSchema, platformRecoverSchema } from './dto/recovery.dto.js';
import type { ResetRequest, ResetComplete } from './dto/recovery.dto.js';

const idsSchema = z.array(z.object({ id: z.string() }));
const invalidReset = () =>
  new BusinessError(400, 'INVALID_RESET_TOKEN', 'The recovery link is invalid or expired.');

@Injectable()
export class RecoveryService {
  constructor(
    private readonly db: PrismaService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  private async revokeCredentials(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    const now = new Date();
    await tx.refreshTokens.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.passwordResetTokens.updateMany({
      where: { userId, usedAt: null, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  private async currentPlatform(tx: Prisma.TransactionClient, actor: Actor): Promise<Users> {
    const user = await tx.users.findUnique({ where: { id: actor.userId } });
    const session = await tx.refreshTokens.findFirst({
      where: {
        userId: actor.userId,
        familyId: actor.sessionId,
        userTokenVersion: actor.tokenVersion,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!user || user.status !== 'active' || user.tokenVersion !== actor.tokenVersion || !session) {
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    }
    if (user.platformRole !== 'platform_admin')
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    return user;
  }

  async requestReset(actor: Actor, input: ResetRequest) {
    // Check the platform actor before resolving a target, avoiding account discovery
    // by a tenant administrator. Repeat under locks before committing the token.
    await this.currentPlatform(this.db, actor);
    const identifier = normalizeIdentifier(input.userIdentifier);
    const initial = await this.db.users.findUnique({
      where: identifier.includes('@') ? { email: identifier } : { username: identifier },
      select: { id: true },
    });
    if (!initial) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const raw = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 60000);
    await this.db.$transaction(async (tx) => {
      // Lock every user first, before a normal read establishes a repeatable-read
      // snapshot. Sorting also handles two administrators recovering each other.
      const ids = [...new Set([actor.userId, initial.id])].sort();
      idsSchema.parse(
        await tx.$queryRaw`SELECT id FROM users WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`,
      );
      await this.currentPlatform(tx, actor);
      const target = await tx.users.findUnique({ where: { id: initial.id } });
      if (!target || target.status !== 'active') throw new BusinessError(409, 'ACCOUNT_INACTIVE');
      await tx.passwordResetTokens.updateMany({
        where: { userId: target.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordResetTokens.create({
        data: {
          id: newId(),
          userId: target.id,
          tokenHash: tokenHash(raw),
          expiresAt,
          createdByPlatformAdminId: actor.userId,
        },
      });
      await writeAudit(tx, {
        actorUserId: actor.userId,
        action: 'account.password_reset.issue',
        objectType: 'user',
        objectId: target.id,
        metadata: { verifiedReason: input.verifiedReason },
      });
    });
    const url = new URL('/password-reset', this.config.get('APP_ORIGIN', { infer: true }));
    url.hash = 'token=' + raw;
    return { resetUrl: url.toString(), expiresAt: expiresAt.toISOString() };
  }

  private async failedReset(userId?: string): Promise<void> {
    await writeAudit(this.db, {
      action: 'account.password_reset.complete',
      objectType: 'user',
      objectId: userId,
      result: 'failure',
    });
  }

  async completeReset(input: ResetComplete): Promise<void> {
    const initial = await this.db.passwordResetTokens.findUnique({
      where: { tokenHash: tokenHash(input.token) },
    });
    if (!initial || initial.usedAt || initial.revokedAt || initial.expiresAt <= new Date()) {
      await this.failedReset(initial?.userId);
      throw invalidReset();
    }
    const passwordHash = await this.auth.hashPassword(input.newPassword);
    const completed = await this.db.$transaction(async (tx) => {
      // All refresh/change/reset paths serialize on this user before any token row.
      idsSchema.parse(
        await tx.$queryRaw`SELECT id FROM users WHERE id=${initial.userId} FOR UPDATE`,
      );
      idsSchema.parse(
        await tx.$queryRaw`SELECT id FROM password_reset_tokens WHERE id=${initial.id} FOR UPDATE`,
      );
      const user = await tx.users.findUnique({ where: { id: initial.userId } });
      const token = await tx.passwordResetTokens.findUnique({ where: { id: initial.id } });
      if (
        !user ||
        user.status !== 'active' ||
        !token ||
        token.usedAt ||
        token.revokedAt ||
        token.expiresAt <= new Date()
      ) {
        await writeAudit(tx, {
          action: 'account.password_reset.complete',
          objectType: 'user',
          objectId: initial.userId,
          result: 'failure',
        });
        return false;
      }
      await tx.users.update({
        where: { id: user.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      await tx.passwordResetTokens.update({
        where: { id: token.id },
        data: { usedAt: new Date() },
      });
      await this.revokeCredentials(tx, user.id);
      await writeAudit(tx, {
        action: 'account.password_reset.complete',
        objectType: 'user',
        objectId: user.id,
      });
      return true;
    });
    if (!completed) throw invalidReset();
    // No access or refresh token is issued. The user must explicitly log in.
  }

  async initializePlatform(value: unknown) {
    const input = platformInitSchema.parse(value);
    const existing = await this.db.users.findUnique({ where: { email: input.email } });
    if (existing) {
      if (existing.platformRole !== 'platform_admin' || existing.username !== input.username) {
        throw new BusinessError(409, 'ACCOUNT_EXISTS');
      }
      return { initialized: false, user: userSummary(existing) };
    }
    const passwordHash = await this.auth.hashPassword(input.password);
    try {
      return await this.db.$transaction(async (tx) => {
        const user = await tx.users.create({
          data: {
            id: newId(),
            email: input.email,
            username: input.username,
            displayName: input.displayName,
            passwordHash,
            platformRole: 'platform_admin',
          },
        });
        await writeAudit(tx, {
          action: 'platform.admin.initialize',
          objectType: 'user',
          objectId: user.id,
          metadata: { source: 'server_command' },
        });
        return { initialized: true, user: userSummary(user) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.db.users.findUnique({ where: { email: input.email } });
        if (winner?.platformRole === 'platform_admin' && winner.username === input.username) {
          return { initialized: false, user: userSummary(winner) };
        }
        throw new BusinessError(409, 'ACCOUNT_EXISTS');
      }
      throw error;
    }
  }

  async recoverPlatform(value: unknown) {
    const input = platformRecoverSchema.parse(value);
    const initial = await this.db.users.findUnique({ where: { email: input.email } });
    if (!initial || initial.platformRole !== 'platform_admin')
      throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const passwordHash = await this.auth.hashPassword(input.password);
    return this.db.$transaction(async (tx) => {
      const user = await this.auth.lockUser(tx, initial.id);
      if (user.platformRole !== 'platform_admin')
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      const changed = await tx.users.update({
        where: { id: user.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      await this.revokeCredentials(tx, user.id);
      await writeAudit(tx, {
        action: 'platform.admin.recover',
        objectType: 'user',
        objectId: user.id,
        metadata: { source: 'server_command', verifiedReason: input.verifiedReason },
      });
      return { recovered: true, user: userSummary(changed) };
    });
  }
}
