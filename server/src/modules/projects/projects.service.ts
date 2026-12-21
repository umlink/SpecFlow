import {
  canGovernProject,
  canManageWebhook,
  isProjectManager,
  projectMemberRoles,
} from '../access/project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Projects } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { calendarDate } from '../../common/utils/calendar.js';
import { writeAudit } from '../../common/utils/audit.js';
import { idempotent } from '../../common/utils/idempotency.js';
import {
  projectResponseSchema,
  memberResponseSchema,
  managedMemberResponseSchema,
  emptyResultSchema,
  memberRoleSchema,
} from './dto/projects.dto.js';
import type { ProjectCreate, ProjectPatch } from './dto/projects.dto.js';
import {
  requirementTerminalStatusValues,
  taskTerminalStatusValues,
} from '../work-items/work-item-status.js';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private async response(sql: Prisma.TransactionClient, row: Projects) {
    const leader = await sql.users.findUniqueOrThrow({
      where: { id: row.leaderId },
      select: { id: true, displayName: true, avatarUrl: true },
    });
    return projectResponseSchema.parse({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      startDate: row.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: row.endDate?.toISOString().slice(0, 10) ?? null,
      status: row.status,
      leader,
      version: row.version,
    });
  }
  private dates(start: Date | null, end: Date | null) {
    if (start && end && end < start)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Project end cannot precede start.',
      );
  }
  private keyInput(
    actor: Actor,
    tenantId: string,
    scope: string,
    key: string,
    path: string,
    body: unknown,
    method = 'POST',
  ) {
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(key))
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Idempotency-Key is required.',
      );
    return {
      userId: actor.userId,
      tenantId,
      scope,
      key,
      path: '/api/tenants/' + tenantId + path,
      body,
      method,
    };
  }

  async create(actor: Actor, tenantId: string, input: ProjectCreate, key: string) {
    try {
      return await dbTransaction(this.db, async (tx) => {
        await this.access.tenant(actor, tenantId, { tx });
        return idempotent(
          tx,
          {
            ...this.keyInput(actor, tenantId, 'project.create', key, '/projects', input),
            validateReplay: async (result: z.infer<typeof projectResponseSchema>) => {
              await this.access.project(actor, tenantId, result.id, { tx });
            },
          },
          projectResponseSchema,
          async () => {
            const startDate = input.startDate ? calendarDate(input.startDate) : null,
              endDate = input.endDate ? calendarDate(input.endDate) : null;
            this.dates(startDate, endDate);
            const project = await tx.projects.create({
              data: {
                id: newId(),
                tenantId,
                key: input.key,
                name: input.name,
                description: input.description ?? null,
                startDate,
                endDate,
                leaderId: actor.userId,
                createdBy: actor.userId,
              },
            });
            await tx.projectMembers.create({
              data: {
                id: newId(),
                tenantId,
                projectId: project.id,
                userId: actor.userId,
                role: 'leader',
                status: 'active',
                joinedAt: new Date(),
              },
            });
            await tx.projectMemberPeriods.create({
              data: {
                id: newId(),
                tenantId,
                projectId: project.id,
                userId: actor.userId,
                joinedAt: new Date(),
              },
            });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'project.create',
              objectType: 'project',
              objectId: project.id,
            });
            return this.response(tx, project);
          },
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new BusinessError(
          409,
          commonErrorCodes.STATE_CONFLICT,
          'Project key already exists.',
        );
      throw error;
    }
  }

  async list(
    actor: Actor,
    tenantId: string,
    input: { offset: number; limit: number; status: 'active' | 'archived' },
  ) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.tenant(actor, tenantId, { tx });
      const where: Prisma.ProjectsWhereInput = {
        tenantId,
        status: input.status,
        ...(!['owner', 'admin'].includes(scope.member.role)
          ? { projectMembersByProjectId: { some: { userId: actor.userId, status: 'active' } } }
          : {}),
      };
      const rows = await tx.projects.findMany({
        where,
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          status: true,
          version: true,
          startDate: true,
          endDate: true,
          leaderId: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: input.offset,
        take: input.limit,
      });
      const leaders = await tx.users.findMany({
        where: { id: { in: rows.map((row) => row.leaderId) } },
        select: { id: true, displayName: true, avatarUrl: true },
      });
      const leaderById = new Map(leaders.map((leader) => [leader.id, leader]));
      const items = rows.map((row) =>
        projectResponseSchema.parse({
          id: row.id,
          key: row.key,
          name: row.name,
          description: row.description,
          status: row.status,
          version: row.version,
          startDate: row.startDate?.toISOString().slice(0, 10) ?? null,
          endDate: row.endDate?.toISOString().slice(0, 10) ?? null,
          leader: leaderById.get(row.leaderId),
        }),
      );
      return {
        items,
        total:
          input.offset === 0 && rows.length < input.limit
            ? rows.length
            : await tx.projects.count({ where }),
        offset: input.offset,
        limit: input.limit,
      };
    });
  }

  async get(actor: Actor, tenantId: string, projectId: string, management = false) {
    const scope = await this.access.project(actor, tenantId, projectId, {
      manage: management,
      requireContent: !management,
    });
    return {
      ...(await this.response(
        this.db,
        await this.db.projects.findUniqueOrThrow({ where: { id: projectId, tenantId } }),
      )),
      canManage: isProjectManager(actor, scope),
      canGovern: canGovernProject(actor, scope),
      ...(management ? { canManageWebhook: canManageWebhook(actor, scope) } : {}),
    };
  }

  async patch(actor: Actor, tenantId: string, projectId: string, input: ProjectPatch) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
        write: true,
        exclusiveProject: true,
      });
      const current = await tx.projects.findUniqueOrThrow({ where: { id: projectId, tenantId } });
      const startDate =
        input.startDate === undefined
          ? current.startDate
          : input.startDate
            ? calendarDate(input.startDate)
            : null;
      const endDate =
        input.endDate === undefined
          ? current.endDate
          : input.endDate
            ? calendarDate(input.endDate)
            : null;
      this.dates(startDate, endDate);
      if (current.version !== input.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const updated = await tx.projects.update({
        where: { id: projectId, version: input.version },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          startDate,
          endDate,
          version: { increment: 1 },
        },
      });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'project.update',
        objectType: 'project',
        objectId: projectId,
      });
      return this.response(tx, updated);
    });
  }

  async lifecycle(
    actor: Actor,
    tenantId: string,
    projectId: string,
    version: number,
    operation: 'archive' | 'restore',
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
        exclusiveProject: true,
      });
      this.requireGovernance(actor, scope);
      return idempotent(
        tx,
        this.keyInput(
          actor,
          tenantId,
          'project.' + operation,
          key,
          '/projects/' + projectId + '/' + operation,
          { version },
        ),
        projectResponseSchema,
        async () => {
          const row = await tx.projects.findUniqueOrThrow({ where: { id: projectId, tenantId } });
          if (row.version !== version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (row.status !== (operation === 'archive' ? 'active' : 'archived'))
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          const updated = await tx.projects.update({
            where: { id: projectId, version },
            data: {
              status: operation === 'archive' ? 'archived' : 'active',
              archivedAt: operation === 'archive' ? new Date() : null,
              archivedBy: operation === 'archive' ? actor.userId : null,
              version: { increment: 1 },
            },
          });
          if (operation === 'archive') {
            await this.invalidate(tx, tenantId, projectId);
            // Invalidate queued deliveries even if the project is restored immediately.
            await tx.projectWebhook.updateMany({
              where: { tenantId, projectId },
              data: { version: { increment: 1 } },
            });
          }
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'project.' + operation,
            objectType: 'project',
            objectId: projectId,
          });
          return this.response(tx, updated);
        },
      );
    });
  }

  private async invalidate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    userId?: string,
  ) {
    // Same scope is held exclusively by archive/revocation. One ordered set
    // update retains every immutable storageKey and its original expiry job.
    await tx.$executeRaw`UPDATE attachments SET status='deleted',deleted_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3)
      WHERE tenant_id=${tenantId} AND project_id=${projectId} AND status='temp' ${userId ? Prisma.sql`AND uploader_id=${userId}` : Prisma.empty} ORDER BY id`;
  }

  async members(
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: { offset: number; limit: number; q?: string },
    candidates = false,
  ) {
    await this.access.project(actor, tenantId, projectId, {
      manage: !candidates,
      requireContent: candidates,
    });
    const where: Prisma.ProjectMembersWhereInput = {
      tenantId,
      projectId,
      status: 'active',
      ...(input.q || candidates
        ? {
            userIdRelation: {
              ...(candidates ? { status: 'active' } : {}),
              ...(input.q ? { displayName: { contains: input.q } } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.projectMembers.findMany({
        where,
        include: {
          userIdRelation: {
            select: {
              displayName: true,
              username: !candidates,
              avatarUrl: !candidates,
              status: !candidates,
            },
          },
        },
        orderBy: { id: 'asc' },
        skip: input.offset,
        take: input.limit,
      }),
      this.db.projectMembers.count({ where }),
    ]);
    return {
      items: rows.map((row) => {
        const user = row.userIdRelation;
        const member = {
          id: row.id,
          userId: row.userId,
          role: row.role,
          status: row.status,
          displayName: user.displayName,
          joinedAt: row.joinedAt.toISOString(),
        };
        return candidates
          ? memberResponseSchema.parse(member)
          : managedMemberResponseSchema.parse({
              ...member,
              username: user.username,
              avatarUrl: user.avatarUrl,
              accountStatus: user.status,
            });
      }),
      total,
      offset: input.offset,
      limit: input.limit,
    };
  }

  async addCandidates(
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: { offset: number; limit: number; q?: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
      });
      const where = {
        tenantId,
        status: 'active',
        userIdRelation: {
          status: 'active',
          ...(input.q ? { displayName: { contains: input.q } } : {}),
        },
      };
      const [rows, total] = await Promise.all([
        tx.tenantMembers.findMany({
          where,
          skip: input.offset,
          take: input.limit,
          orderBy: { id: 'asc' },
          include: { userIdRelation: { select: { displayName: true } } },
        }),
        tx.tenantMembers.count({ where }),
      ]);
      return {
        items: rows.map((row) =>
          memberResponseSchema.parse({
            id: row.id,
            userId: row.userId,
            displayName: row.userIdRelation.displayName,
            role: 'member',
            status: row.status,
            joinedAt: row.joinedAt?.toISOString() ?? '',
          }),
        ),
        total,
        offset: input.offset,
        limit: input.limit,
      };
    });
  }

  private async targetAccount(tx: Prisma.TransactionClient, actor: Actor, userId: string) {
    await this.access.account(actor, { tx });
    const [target] = z
      .array(z.object({ status: z.string() }))
      .parse(await tx.$queryRaw`SELECT status FROM users WHERE id=${userId} FOR SHARE`);
    if (target?.status !== 'active')
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Target account must be active.',
      );
  }

  private async target(tx: Prisma.TransactionClient, tenantId: string, userId: string) {
    const rows = z
      .array(z.object({ status: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT status FROM tenant_members WHERE tenant_id=${tenantId} AND user_id=${userId} FOR SHARE`,
      );
    if (rows[0]?.status !== 'active')
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Target must be an active tenant member.',
      );
  }

  async addMember(actor: Actor, tenantId: string, projectId: string, userId: string, key: string) {
    return dbTransaction(this.db, async (tx) => {
      await this.targetAccount(tx, actor, userId);
      await this.access.tenant(actor, tenantId, { tx });
      await this.target(tx, tenantId, userId);
      await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
        exclusiveProject: true,
      });
      return idempotent(
        tx,
        this.keyInput(
          actor,
          tenantId,
          'project.member.add',
          key,
          '/projects/' + projectId + '/members',
          { userId },
        ),
        memberResponseSchema,
        async () => {
          const old = await tx.projectMembers.findUnique({
            where: { projectId_userId: { projectId, userId } },
          });
          if (old?.status === 'active') throw new BusinessError(409, 'ALREADY_MEMBER');
          const now = new Date();
          const row = await tx.projectMembers.upsert({
            where: { projectId_userId: { projectId, userId } },
            create: {
              id: newId(),
              tenantId,
              projectId,
              userId,
              role: 'member',
              status: 'active',
              joinedAt: now,
            },
            update: { role: 'member', status: 'active', joinedAt: now, removedAt: null },
          });
          await tx.projectMemberPeriods.create({
            data: { id: newId(), tenantId, projectId, userId, joinedAt: now },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'project.member.add',
            objectType: 'project',
            objectId: projectId,
            metadata: { userId },
          });
          const user = await tx.users.findUniqueOrThrow({
            where: { id: userId },
            select: { displayName: true },
          });
          return {
            ...user,
            id: row.id,
            userId,
            role: row.role,
            status: row.status,
            joinedAt: row.joinedAt.toISOString(),
          };
        },
      );
    });
  }

  private requireGovernance(actor: Actor, scope: Parameters<typeof canGovernProject>[1]): void {
    if (!canGovernProject(actor, scope)) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  }

  async updateMemberRole(
    actor: Actor,
    tenantId: string,
    projectId: string,
    userId: string,
    input: z.infer<typeof memberRoleSchema>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.targetAccount(tx, actor, userId);
      await this.access.tenant(actor, tenantId, { tx });
      await this.target(tx, tenantId, userId);
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
        exclusiveProject: true,
      });
      this.requireGovernance(actor, scope);
      return idempotent(
        tx,
        this.keyInput(
          actor,
          tenantId,
          'project.member.role',
          key,
          '/projects/' + projectId + '/members/' + userId + '/role',
          input,
          'PATCH',
        ),
        memberResponseSchema,
        async () => {
          if (scope.project.version !== input.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          const membership = await tx.projectMembers.findUnique({
            where: { projectId_userId: { projectId, userId } },
          });
          if (!membership || membership.status !== 'active')
            throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (scope.project.leaderId === userId || membership.role === projectMemberRoles.leader)
            throw new BusinessError(
              409,
              commonErrorCodes.STATE_CONFLICT,
              'Transfer the project leader first.',
            );
          const updated = await tx.projectMembers.update({
            where: { id: membership.id },
            data: { role: input.role },
          });
          await tx.projects.update({
            where: { id: projectId, version: input.version },
            data: { version: { increment: 1 } },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'project.member.role',
            objectType: 'project',
            objectId: projectId,
            metadata: { userId, previousRole: membership.role, role: input.role },
          });
          const user = await tx.users.findUniqueOrThrow({
            where: { id: userId },
            select: { displayName: true },
          });
          return {
            id: updated.id,
            userId: updated.userId,
            role: updated.role,
            status: updated.status,
            displayName: user.displayName,
            joinedAt: updated.joinedAt.toISOString(),
          };
        },
      );
    });
  }

  async transfer(
    actor: Actor,
    tenantId: string,
    projectId: string,
    userId: string,
    version: number,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.targetAccount(tx, actor, userId);
      await this.access.tenant(actor, tenantId, { tx });
      await this.target(tx, tenantId, userId);
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        requireContent: false,
        exclusiveProject: true,
      });
      this.requireGovernance(actor, scope);
      return idempotent(
        tx,
        this.keyInput(
          actor,
          tenantId,
          'project.leader.transfer',
          key,
          '/projects/' + projectId + '/leader-transfer',
          { targetUserId: userId, version },
        ),
        projectResponseSchema,
        async () => {
          if (scope.project.version !== version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          const target = await tx.projectMembers.findUnique({
            where: { projectId_userId: { projectId, userId } },
          });
          if (target?.status !== 'active')
            throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
          await tx.projectMembers.updateMany({
            where: { tenantId, projectId, status: 'active', role: 'leader' },
            data: { role: 'member' },
          });
          await tx.projectMembers.update({ where: { id: target.id }, data: { role: 'leader' } });
          const updated = await tx.projects.update({
            where: { id: projectId, version },
            data: { leaderId: userId, version: { increment: 1 } },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'project.leader.transfer',
            objectType: 'project',
            objectId: projectId,
          });
          return this.response(tx, updated);
        },
      );
    });
  }

  async remove(
    actor: Actor,
    tenantId: string,
    projectId: string,
    userId: string,
    confirm: boolean,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.tenant(actor, tenantId, { tx });
        const scope = await this.access.project(actor, tenantId, projectId, {
          tx,
          manage: true,
          requireContent: false,
          exclusiveProject: true,
        });
        if (scope.project.leaderId === userId)
          throw new BusinessError(
            409,
            commonErrorCodes.STATE_CONFLICT,
            'Transfer the project leader first.',
          );
        return idempotent(
          tx,
          this.keyInput(
            actor,
            tenantId,
            'project.member.remove',
            key,
            '/projects/' + projectId + '/members/' + userId,
            { confirmUnassign: confirm },
            'DELETE',
          ),
          emptyResultSchema,
          async () => {
            const membership = await tx.projectMembers.findUnique({
              where: { projectId_userId: { projectId, userId } },
            });
            if (!membership || membership.status !== 'active')
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (
              !canGovernProject(actor, scope) &&
              (membership.role !== projectMemberRoles.member || userId === actor.userId)
            )
              throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
            const requirementWhere = {
              tenantId,
              projectId,
              assigneeId: userId,
              status: { notIn: [...requirementTerminalStatusValues] },
            };
            const taskWhere = {
              tenantId,
              projectId,
              assigneeId: userId,
              status: { notIn: [...taskTerminalStatusValues] },
            };
            if (
              !confirm &&
              ((await tx.requirements.findFirst({
                where: requirementWhere,
                select: { id: true },
              })) ||
                (await tx.tasks.findFirst({ where: taskWhere, select: { id: true } })))
            )
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Reassign or explicitly confirm unassignment.',
              );
            // Updates take locks in the fixed requirement -> task -> attachment
            // order, with no per-object SQL or unbounded ID parameter arrays.
            const unassignedRequirements =
              await tx.$executeRaw`UPDATE requirements SET assignee_id=NULL,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND assignee_id=${userId} AND status NOT IN (${Prisma.join(requirementTerminalStatusValues)}) ORDER BY id`;
            const unassignedTasks =
              await tx.$executeRaw`UPDATE tasks SET assignee_id=NULL,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND assignee_id=${userId} AND status NOT IN (${Prisma.join(taskTerminalStatusValues)}) ORDER BY id`;
            await tx.projectMembers.update({
              where: { id: membership.id },
              data: { status: 'removed', removedAt: new Date() },
            });
            await tx.projectMemberPeriods.updateMany({
              where: { tenantId, projectId, userId, leftAt: null },
              data: { leftAt: new Date() },
            });
            await this.invalidate(tx, tenantId, projectId, userId);
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'project.member.remove',
              objectType: 'project',
              objectId: projectId,
              metadata: {
                userId,
                unassignedTasks,
                unassignedRequirements,
              },
            });
            return {};
          },
        );
      },
      { maxWait: 200, timeout: 10000 },
    );
  }
}
