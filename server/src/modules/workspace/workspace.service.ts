import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { Tenants, TenantSettings, TenantMembers, Users, Invitations } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Environment } from '../../config/environment.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { todayIn } from '../../common/utils/calendar.js';
import { AccessService } from '../access/access.service.js';
import { AuthService, tokenHash } from '../identity/auth.service.js';
import type { Actor } from '../identity/actor.js';
import {
  requirementUnfinishedStatusValues,
  taskExecutionStatusValues,
} from '../work-items/work-item-status.js';
import { aiRequestStatusValues } from '../ai/ai-request-status.js';
import type {
  CreateTenant,
  SettingsPatch,
  MemberQuery,
  InvitationQuery,
} from './dto/workspace.dto.js';

const ids = z.array(z.object({ id: z.string() }));
export const tenantView = (tenant: Tenants) => ({
  id: tenant.id,
  name: tenant.name,
  slug: tenant.slug,
  status: tenant.status,
  ownerUserId: tenant.ownerUserId,
  activatedAt: tenant.activatedAt?.toISOString() ?? null,
  version: tenant.version,
});
const memberView = (
  member: TenantMembers,
  user: Pick<Users, 'id' | 'displayName' | 'email' | 'username'>,
) => ({
  id: member.id,
  userId: user.id,
  role: member.role,
  status: member.status,
  displayName: user.displayName,
  email: user.email,
  username: user.username,
});
const invitationView = (invite: Invitations) => ({
  id: invite.id,
  email: invite.email,
  type: invite.type,
  status: invite.status,
  expiresAt: invite.expiresAt.toISOString(),
});
const settingsView = (name: string, s: TenantSettings) => ({
  name,
  timezone: s.timezone,
  riskOverloadTaskCount: s.riskOverloadTaskCount,
  riskOverloadHours: s.riskOverloadHours.toFixed(2),
  riskDueSoonDays: s.riskDueSoonDays,
  riskCompletionThreshold: s.riskCompletionThreshold.toFixed(4),
  riskOvertimeMultiplier: s.riskOvertimeMultiplier.toFixed(2),
  timesheetStepHours: s.timesheetStepHours.toFixed(2),
  timesheetDailyMaxHours: s.timesheetDailyMaxHours.toFixed(2),
  timesheetEditWindowDays: s.timesheetEditWindowDays,
  workdays: z.array(z.number()).parse(s.workdays),
  standardDailyHours: s.standardDailyHours.toFixed(2),
  developerAccessEnabled: s.developerAccessEnabled,
  notificationDefaults: z.record(z.string(), z.boolean()).parse(s.notificationDefaults),
  version: s.version,
});

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<Environment, true>,
  ) {}
  private async platform(actor: Actor, tx: Prisma.TransactionClient = this.db) {
    const current = await this.access.account(actor, { tx });
    if (current.platformRole !== 'platform_admin')
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  }
  private async lockedTenant(tx: Prisma.TransactionClient, id: string) {
    const rows = ids.parse(await tx.$queryRaw`SELECT id FROM tenants WHERE id=${id} FOR UPDATE`);
    if (!rows.length) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return tx.tenants.findUniqueOrThrow({ where: { id } });
  }
  private async invite(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    email: string,
    type: 'owner' | 'member',
  ) {
    const now = new Date();
    await tx.invitations.updateMany({
      where: { tenantId, email, type, status: 'pending' },
      data: { status: 'revoked', revokedAt: now },
    });
    const raw = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 7 * 86400000);
    const row = await tx.invitations.create({
      data: {
        id: newId(),
        tenantId,
        email,
        type,
        tokenHash: tokenHash(raw),
        expiresAt,
        createdBy: actor.userId,
      },
    });
    const link = new URL('/invitations/accept', this.config.get('APP_ORIGIN', { infer: true }));
    link.hash = 'token=' + raw;
    await writeAudit(tx, {
      tenantId: type === 'owner' ? null : tenantId,
      actorUserId: actor.userId,
      action: 'invitation.issue',
      objectType: 'invitation',
      objectId: row.id,
    });
    return { id: row.id, invitationUrl: link.toString(), expiresAt: expiresAt.toISOString() };
  }
  async platformList(actor: Actor, query: { offset: number; limit: number }) {
    return this.db.$transaction(async (tx) => {
      await this.platform(actor, tx);
      const [total, rows] = await Promise.all([
        tx.tenants.count(),
        tx.tenants.findMany({
          skip: query.offset,
          take: query.limit,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: { tenantSettingsByTenantId: true },
        }),
      ]);
      const ranges = rows.map((t) => ({
        tenantId: t.id,
        month: todayIn(t.tenantSettingsByTenantId?.timezone ?? 'Asia/Shanghai').slice(0, 7),
      }));
      const usage = ranges.length
        ? await tx.aiUsageMonthly.groupBy({
            by: ['tenantId', 'month'],
            where: { OR: ranges },
            _sum: { totalTokens: true },
          })
        : [];
      return {
        items: rows.map((t) => ({
          ...tenantView(t),
          usage: {
            month: ranges.find((r) => r.tenantId === t.id)?.month ?? '',
            totalTokens: (
              usage.find((r) => r.tenantId === t.id)?._sum.totalTokens ?? 0n
            ).toString(),
          },
        })),
        total,
        ...query,
      };
    });
  }
  async createTenant(actor: Actor, input: CreateTenant) {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.platform(actor, tx);
        const tenant = await tx.tenants.create({
          data: { id: newId(), name: input.name, slug: input.slug },
        });
        await tx.tenantSettings.create({ data: { tenantId: tenant.id, notificationDefaults: {} } });
        const invitation = await this.invite(tx, actor, tenant.id, input.ownerEmail, 'owner');
        await writeAudit(tx, {
          actorUserId: actor.userId,
          action: 'tenant.create',
          objectType: 'tenant',
          objectId: tenant.id,
        });
        return { tenant: tenantView(tenant), invitation };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new BusinessError(
          409,
          commonErrorCodes.STATE_CONFLICT,
          'Organization slug is already in use.',
        );
      throw error;
    }
  }
  async lifecycle(actor: Actor, id: string, version: number, action: 'disable' | 'enable') {
    return this.db.$transaction(async (tx) => {
      await this.platform(actor, tx);
      const tenant = await this.lockedTenant(tx, id);
      if (tenant.version !== version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      if (
        (action === 'disable' && tenant.status === 'disabled') ||
        (action === 'enable' && tenant.status !== 'disabled')
      )
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      if (action === 'disable') {
        ids.parse(
          await tx.$queryRaw`SELECT id FROM attachments WHERE tenant_id=${id} AND status='temp' ORDER BY id FOR UPDATE`,
        );
        await tx.attachments.updateMany({
          where: { tenantId: id, status: 'temp' },
          data: { status: 'deleted', deletedAt: new Date() },
        });
        await this.invalidateAi(tx, { tenantId: id });
      }
      const updated = await tx.tenants.update({
        where: { id },
        data: {
          status: action === 'disable' ? 'disabled' : tenant.activatedAt ? 'active' : 'pending',
          disabledAt: action === 'disable' ? new Date() : null,
          disabledBy: action === 'disable' ? actor.userId : null,
          version: { increment: 1 },
        },
      });
      await writeAudit(tx, {
        actorUserId: actor.userId,
        action: 'tenant.' + action,
        objectType: 'tenant',
        objectId: id,
      });
      return tenantView(updated);
    });
  }
  async ownerInvitation(actor: Actor, id: string, email: string, version: number) {
    return this.db.$transaction(async (tx) => {
      await this.platform(actor, tx);
      const tenant = await this.lockedTenant(tx, id);
      if (tenant.version !== version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      if (tenant.status !== 'pending' || tenant.activatedAt)
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      await tx.invitations.updateMany({
        where: { tenantId: id, type: 'owner', status: 'pending' },
        data: { status: 'revoked', revokedAt: new Date() },
      });
      await tx.tenants.update({ where: { id }, data: { version: { increment: 1 } } });
      return this.invite(tx, actor, id, email, 'owner');
    });
  }
  async inspect(raw: string) {
    const row = await this.db.invitations.findUnique({
      where: { tokenHash: tokenHash(raw) },
      include: { tenantIdRelation: true },
    });
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return {
      type: row.type,
      tenantName: row.tenantIdRelation.name,
      expiresAt: row.expiresAt.toISOString(),
      availability:
        row.status === 'used'
          ? 'used'
          : row.status === 'revoked'
            ? 'revoked'
            : row.expiresAt <= new Date()
              ? 'expired'
              : row.tenantIdRelation.status === 'disabled'
                ? 'tenant_unavailable'
                : 'available',
    };
  }
  async accept(actor: Actor, raw: string) {
    const initial = await this.db.invitations.findUnique({ where: { tokenHash: tokenHash(raw) } });
    if (!initial) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return this.db.$transaction(async (tx) => {
      await this.access.account(actor, { tx });
      const tenant = await this.lockedTenant(tx, initial.tenantId);
      ids.parse(
        await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${tenant.id} AND user_id=${actor.userId} FOR UPDATE`,
      );
      ids.parse(await tx.$queryRaw`SELECT id FROM invitations WHERE id=${initial.id} FOR UPDATE`);
      const invite = await tx.invitations.findUniqueOrThrow({ where: { id: initial.id } });
      const user = await tx.users.findUniqueOrThrow({ where: { id: actor.userId } });
      if (invite.email !== user.email) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (invite.status !== 'pending' || invite.expiresAt <= new Date())
        throw new BusinessError(409, 'INVALID_INVITATION');
      if (tenant.status === 'disabled') throw new BusinessError(403, 'TENANT_DISABLED');
      const member = await tx.tenantMembers.findUnique({
        where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
      });
      if (invite.type === 'owner') {
        if (tenant.status !== 'pending' || tenant.ownerUserId || tenant.activatedAt)
          throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
        await tx.tenants.update({
          where: { id: tenant.id },
          data: {
            ownerUserId: user.id,
            activatedAt: new Date(),
            status: 'active',
            version: { increment: 1 },
          },
        });
      } else {
        if (tenant.status !== 'active') throw new BusinessError(403, 'TENANT_DISABLED');
        if (member?.status === 'active') throw new BusinessError(409, 'ALREADY_MEMBER');
        if (member?.status === 'disabled') throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
      }
      const result = await tx.tenantMembers.upsert({
        where: { tenantId_userId: { tenantId: tenant.id, userId: user.id } },
        create: {
          id: newId(),
          tenantId: tenant.id,
          userId: user.id,
          role: invite.type === 'owner' ? 'owner' : 'member',
          status: 'active',
          joinedAt: new Date(),
        },
        update: {
          role: invite.type === 'owner' ? 'owner' : 'member',
          status: 'active',
          removedAt: null,
          joinedAt: new Date(),
        },
      });
      await tx.invitations.update({
        where: { id: invite.id },
        data: { status: 'used', usedAt: new Date(), usedBy: user.id },
      });
      await writeAudit(tx, {
        tenantId: tenant.id,
        actorUserId: user.id,
        action: 'invitation.accept',
        objectType: 'invitation',
        objectId: invite.id,
      });
      return memberView(result, user);
    });
  }
  async invitations(actor: Actor, tenantId: string, query: InvitationQuery) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      const where = { tenantId, type: 'member' };
      const [rows, total] = await Promise.all([
        tx.invitations.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: query.offset,
          take: query.limit,
        }),
        tx.invitations.count({ where }),
      ]);
      return { items: rows.map(invitationView), total, offset: query.offset, limit: query.limit };
    });
  }
  private async inviteEligibility(tx: Prisma.TransactionClient, tenantId: string, email: string) {
    const user = await tx.users.findUnique({ where: { email } });
    const member = user
      ? await tx.tenantMembers.findUnique({
          where: { tenantId_userId: { tenantId, userId: user.id } },
        })
      : null;
    if (member?.status === 'active') throw new BusinessError(409, 'ALREADY_MEMBER');
    if (member?.status === 'disabled') throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
  }
  async createInvitation(actor: Actor, tenantId: string, email: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true, exclusiveTenant: true });
      await this.inviteEligibility(tx, tenantId, email);
      return this.invite(tx, actor, tenantId, email, 'member');
    });
  }
  async invitationAction(
    actor: Actor,
    tenantId: string,
    id: string,
    action: 'revoke' | 'regenerate',
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true, exclusiveTenant: true });
      ids.parse(
        await tx.$queryRaw`SELECT id FROM invitations WHERE id=${id} AND tenant_id=${tenantId} FOR UPDATE`,
      );
      const invite = await tx.invitations.findFirst({ where: { id, tenantId, type: 'member' } });
      if (!invite) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (action === 'regenerate') {
        await this.inviteEligibility(tx, tenantId, invite.email);
        return this.invite(tx, actor, tenantId, invite.email, 'member');
      }
      const updated =
        invite.status === 'pending'
          ? await tx.invitations.update({
              where: { id },
              data: { status: 'revoked', revokedAt: new Date() },
            })
          : invite;
      if (invite.status === 'pending')
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'invitation.revoke',
          objectType: 'invitation',
          objectId: id,
        });
      return invitationView(updated);
    });
  }
  async members(actor: Actor, tenantId: string, query: MemberQuery) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      const { offset, limit, status, role } = query;
      const where = { tenantId, ...(status ? { status } : {}), ...(role ? { role } : {}) };
      const [rows, total] = await Promise.all([
        tx.tenantMembers.findMany({
          where,
          include: {
            userIdRelation: {
              select: { id: true, displayName: true, email: true, username: true },
            },
          },
          orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
          skip: offset,
          take: limit,
        }),
        tx.tenantMembers.count({ where }),
      ]);
      return {
        items: rows.map((row) => memberView(row, row.userIdRelation)),
        total,
        offset,
        limit,
      };
    });
  }
  async memberRole(actor: Actor, tenantId: string, userId: string, role: 'admin' | 'member') {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true, exclusiveTenant: true });
      ids.parse(
        await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${tenantId} AND user_id=${userId} FOR UPDATE`,
      );
      const member = await tx.tenantMembers.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      });
      if (!member) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (member.role === 'owner') throw new BusinessError(409, 'OWNER_TRANSFER_REQUIRED');
      if (member.status !== 'active') throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
      const updated = await tx.tenantMembers.update({ where: { id: member.id }, data: { role } });
      if (member.role !== role)
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'member.role',
          objectType: 'member',
          objectId: member.id,
          metadata: { from: member.role, to: role },
        });
      return memberView(updated, await tx.users.findUniqueOrThrow({ where: { id: userId } }));
    });
  }
  private async invalidateAi(tx: Prisma.TransactionClient, where: Prisma.AiRequestsWhereInput) {
    await tx.aiRequests.updateMany({
      where: {
        ...where,
        OR: [
          { status: aiRequestStatusValues.processing },
          { status: aiRequestStatusValues.success, feature: 'breakdown', confirmedAt: null },
        ],
      },
      data: { status: aiRequestStatusValues.invalid, errorCode: 'ACCESS_REVOKED' },
    });
  }
  async memberAction(
    actor: Actor,
    tenantId: string,
    userId: string,
    action: 'disable' | 'restore' | 'remove',
    confirmUnassign = false,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await this.access.tenant(actor, tenantId, { tx, manage: true, exclusiveTenant: true });
        ids.parse(
          await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${tenantId} AND user_id=${userId} FOR UPDATE`,
        );
        const member = await tx.tenantMembers.findUnique({
          where: { tenantId_userId: { tenantId, userId } },
        });
        if (!member) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        if (member.role === 'owner') throw new BusinessError(409, 'OWNER_TRANSFER_REQUIRED');
        if (action === 'restore') {
          if (member.status !== 'disabled')
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
        } else {
          if (
            (action === 'disable' && member.status !== 'active') ||
            (action === 'remove' && member.status === 'removed')
          )
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const projects = ids.parse(
            await tx.$queryRaw`SELECT id FROM projects WHERE tenant_id=${tenantId} AND (leader_id=${userId} OR id IN (SELECT project_id FROM project_members WHERE tenant_id=${tenantId} AND user_id=${userId} AND status='active')) ORDER BY id FOR UPDATE`,
          );
          if (await tx.projects.count({ where: { tenantId, leaderId: userId } }))
            throw new BusinessError(409, 'LEADER_TRANSFER_REQUIRED');
          const taskWhere = {
            tenantId,
            assigneeId: userId,
            status: { in: [...taskExecutionStatusValues] },
          };
          const reqWhere = {
            tenantId,
            assigneeId: userId,
            status: { in: [...requirementUnfinishedStatusValues] },
          };
          if (
            !confirmUnassign &&
            (await tx.tasks.count({ where: taskWhere })) +
              (await tx.requirements.count({ where: reqWhere })) >
              0
          )
            throw new BusinessError(409, 'ASSIGNMENT_HANDOVER_REQUIRED');
          if (projects.length) {
            ids.parse(
              await tx.$queryRaw`SELECT id FROM requirements WHERE tenant_id=${tenantId} AND assignee_id=${userId} ORDER BY id FOR UPDATE`,
            );
            ids.parse(
              await tx.$queryRaw`SELECT id FROM tasks WHERE tenant_id=${tenantId} AND assignee_id=${userId} ORDER BY id FOR UPDATE`,
            );
          }
          await tx.requirements.updateMany({
            where: reqWhere,
            data: { assigneeId: null, version: { increment: 1 } },
          });
          await tx.tasks.updateMany({
            where: taskWhere,
            data: { assigneeId: null, version: { increment: 1 } },
          });
          const now = new Date();
          await tx.projectMembers.updateMany({
            where: { tenantId, userId, status: 'active' },
            data: { status: 'removed', removedAt: now },
          });
          await tx.projectMemberPeriods.updateMany({
            where: { tenantId, userId, leftAt: null },
            data: { leftAt: now },
          });
          const user = await tx.users.findUniqueOrThrow({ where: { id: userId } });
          await tx.invitations.updateMany({
            where: { tenantId, email: user.email, type: 'member', status: 'pending' },
            data: { status: 'revoked', revokedAt: now },
          });
          ids.parse(
            await tx.$queryRaw`SELECT id FROM attachments WHERE tenant_id=${tenantId} AND uploader_id=${userId} AND status='temp' ORDER BY id FOR UPDATE`,
          );
          await tx.attachments.updateMany({
            where: { tenantId, uploaderId: userId, status: 'temp' },
            data: { status: 'deleted', deletedAt: now },
          });
          await this.invalidateAi(tx, { tenantId, userId });
        }
        const updated = await tx.tenantMembers.update({
          where: { id: member.id },
          data: {
            status: action === 'restore' ? 'active' : action === 'disable' ? 'disabled' : 'removed',
            removedAt: action === 'remove' ? new Date() : null,
          },
        });
        await writeAudit(tx, {
          tenantId,
          actorUserId: actor.userId,
          action: 'member.' + action,
          objectType: 'member',
          objectId: member.id,
        });
        return memberView(updated, await tx.users.findUniqueOrThrow({ where: { id: userId } }));
      },
      { timeout: 10000 },
    );
  }
  async transferOwner(actor: Actor, tenantId: string, targetId: string, version: number) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.tenant(actor, tenantId, {
        tx,
        manage: true,
        exclusiveTenant: true,
      });
      if (scope.member.role !== 'owner' || scope.tenant.ownerUserId !== actor.userId)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      if (scope.tenant.version !== version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      if (targetId === actor.userId) throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      ids.parse(
        await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${tenantId} AND user_id IN (${Prisma.join([actor.userId, targetId].sort())}) ORDER BY id FOR UPDATE`,
      );
      const target = await tx.tenantMembers.findUnique({
        where: { tenantId_userId: { tenantId, userId: targetId } },
      });
      if (target?.status !== 'active')
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      await tx.tenantMembers.update({ where: { id: scope.member.id }, data: { role: 'admin' } });
      await tx.tenantMembers.update({ where: { id: target.id }, data: { role: 'owner' } });
      const updated = await tx.tenants.update({
        where: { id: tenantId },
        data: { ownerUserId: targetId, version: { increment: 1 } },
      });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'tenant.owner_transfer',
        objectType: 'tenant',
        objectId: tenantId,
        metadata: { targetUserId: targetId },
      });
      return tenantView(updated);
    });
  }
  async settings(actor: Actor, tenantId: string) {
    const scope = await this.access.tenant(actor, tenantId, { manage: true });
    const row = await this.db.tenantSettings.findUnique({ where: { tenantId } });
    if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    return settingsView(scope.tenant.name, row);
  }
  async updateSettings(actor: Actor, tenantId: string, input: SettingsPatch) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.tenant(actor, tenantId, {
        tx,
        manage: true,
        exclusiveTenant: true,
      });
      await tx.$queryRaw`SELECT tenant_id FROM tenant_settings WHERE tenant_id=${tenantId} FOR UPDATE`;
      const settings = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } });
      if (settings.version !== input.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const { version, name, notificationDefaults, ...fields } = input;
      const notification = notificationDefaults
        ? {
            ...z.record(z.string(), z.boolean()).parse(settings.notificationDefaults),
            ...notificationDefaults,
          }
        : undefined;
      const row = await tx.tenantSettings.update({
        where: { tenantId },
        data: {
          ...fields,
          ...(notification
            ? { notificationDefaults: z.record(z.string(), z.boolean()).parse(notification) }
            : {}),
          version: version + 1,
        },
      });
      if (name !== undefined)
        await tx.tenants.update({
          where: { id: tenantId },
          data: { name, version: { increment: 1 } },
        });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'tenant.settings',
        objectType: 'tenant',
        objectId: tenantId,
      });
      return settingsView(name ?? scope.tenant.name, row);
    });
  }
  async myTenants(actor: Actor) {
    await this.access.account(actor);
    return this.auth.tenants(actor.userId);
  }
  async switchTenant(actor: Actor, tenantId: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.account(actor, { tx });
      ids.parse(await tx.$queryRaw`SELECT id FROM tenants WHERE id=${tenantId} FOR SHARE`);
      ids.parse(
        await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${tenantId} AND user_id=${actor.userId} FOR SHARE`,
      );
      const tenant = await tx.tenants.findUnique({ where: { id: tenantId } });
      const member = await tx.tenantMembers.findUnique({
        where: { tenantId_userId: { tenantId, userId: actor.userId } },
      });
      if (!tenant || tenant.status !== 'active') throw new BusinessError(403, 'TENANT_DISABLED');
      if (member?.status !== 'active') throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
      return this.auth.issueAccess(actor, tenantId);
    });
  }
}
