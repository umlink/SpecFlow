import { isProjectManager } from './project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import type { Actor } from '../identity/actor.js';

const counterSchema = z
  .union([z.number().int(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative().max(4294967295));
const accountSchema = z.object({
  id: z.string(),
  status: z.string(),
  tokenVersion: counterSchema,
  platformRole: z.string(),
});
const tenantSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  ownerUserId: z.string().nullable(),
  version: counterSchema,
});
const memberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  status: z.string(),
  role: z.string(),
});
const projectSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  status: z.string(),
  leaderId: z.string(),
  version: counterSchema,
  name: z.string(),
});
export type AccountContext = z.infer<typeof accountSchema>;
export type TenantContext = {
  tenant: z.infer<typeof tenantSchema>;
  member: z.infer<typeof memberSchema>;
};
export type ProjectContext = TenantContext & {
  project: z.infer<typeof projectSchema>;
  projectMember: z.infer<typeof memberSchema> | null;
};
type TransactionOptions = { tx?: Prisma.TransactionClient; protect?: boolean };

type ProjectOptions = TransactionOptions & {
  write?: boolean;
  manage?: boolean;
  requireContent?: boolean;
  exclusiveProject?: boolean;
};
const jsonValue = (value: unknown): unknown =>
  typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
const readScopeSchema = z.object({
  account: z.preprocess(jsonValue, accountSchema),
  sessionActive: z.union([z.boolean(), z.number(), z.bigint()]).transform(Boolean),
  tenant: z.preprocess(jsonValue, tenantSchema.nullable()),
  member: z.preprocess(jsonValue, memberSchema.nullable()),
  project: z.preprocess(jsonValue, projectSchema.nullable()),
  membership: z.preprocess(jsonValue, memberSchema.nullable()),
  developerAccessEnabled: z
    .union([z.boolean(), z.number(), z.bigint()])
    .nullable()
    .transform(Boolean),
});
function projectContext(
  actor: Actor,
  scope: TenantContext,
  project: z.infer<typeof projectSchema>,
  membership: z.infer<typeof memberSchema> | null | undefined,
  options: ProjectOptions,
): ProjectContext {
  const projectMember = membership?.status === 'active' ? membership : null;
  if (options.requireContent !== false && !projectMember)
    throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
  const context = { ...scope, project, projectMember };
  const canManage = isProjectManager(actor, context);
  if (options.manage && !canManage) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  if (options.requireContent === false && !options.manage && !projectMember)
    throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
  if (options.write && project.status !== 'active')
    throw new BusinessError(409, 'PROJECT_ARCHIVED');
  return context;
}

@Injectable()
export class AccessService {
  constructor(private readonly db: PrismaService) {}

  async account(actor: Actor, options: TransactionOptions = {}): Promise<AccountContext> {
    const sql = options.tx ?? this.db;
    const lock = options.tx && options.protect !== false ? Prisma.sql`FOR SHARE` : Prisma.empty;
    const [user] = z
      .array(accountSchema)
      .parse(
        await sql.$queryRaw`SELECT id,status,token_version AS tokenVersion,platform_role AS platformRole FROM users WHERE id=${actor.userId} ${lock}`,
      );
    if (!user || user.status !== 'active' || user.tokenVersion !== actor.tokenVersion)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    if (actor.personalTokenId) {
      await this.personalToken(sql, actor, Prisma.empty);
      return user;
    }
    const sessions = z
      .array(z.object({ id: z.string() }))
      .parse(
        await sql.$queryRaw`SELECT id FROM refresh_tokens WHERE user_id=${actor.userId} AND family_id=${actor.sessionId} AND user_token_version=${actor.tokenVersion} AND revoked_at IS NULL AND expires_at > UTC_TIMESTAMP(3) ${lock}`,
      );
    if (!sessions.length) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return user;
  }

  private async personalToken(
    sql: Prisma.TransactionClient | PrismaService,
    actor: Actor,
    lock: Prisma.Sql,
  ) {
    const rows = z
      .array(z.object({ id: z.string() }))
      .parse(
        await sql.$queryRaw`SELECT id FROM personal_access_tokens WHERE id=${actor.personalTokenId} AND user_id=${actor.userId} AND tenant_id=${actor.tenantId} AND user_token_version=${actor.tokenVersion} AND scope='developer' AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP(3) ${lock}`,
      );
    if (!rows.length) throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
  }

  async tenant(
    actor: Actor,
    tenantId: string,
    options: TransactionOptions & {
      manage?: boolean;
      exclusiveTenant?: boolean;
      exclusiveMember?: boolean;
    } = {},
  ): Promise<TenantContext> {
    const protect =
      options.protect !== false ||
      options.manage ||
      options.exclusiveTenant ||
      options.exclusiveMember;
    await this.account(actor, { ...options, protect: Boolean(protect) });
    if (actor.tenantId !== tenantId) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    const sql = options.tx ?? this.db;
    const lock =
      options.tx && protect
        ? options.exclusiveTenant
          ? Prisma.sql`FOR UPDATE`
          : Prisma.sql`FOR SHARE`
        : Prisma.empty;
    const [tenant] = z
      .array(tenantSchema)
      .parse(
        await sql.$queryRaw`SELECT id,name,status,owner_user_id AS ownerUserId,version FROM tenants WHERE id=${tenantId} ${lock}`,
      );
    if (!tenant) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (tenant.status !== 'active') throw new BusinessError(403, 'TENANT_DISABLED');
    const memberLock =
      options.tx && protect
        ? options.exclusiveMember
          ? Prisma.sql`FOR UPDATE`
          : Prisma.sql`FOR SHARE`
        : Prisma.empty;
    const [member] = z
      .array(memberSchema)
      .parse(
        await sql.$queryRaw`SELECT id,user_id AS userId,status,role FROM tenant_members WHERE tenant_id=${tenantId} AND user_id=${actor.userId} ${memberLock}`,
      );
    if (!member || member.status !== 'active') throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
    if (options.manage && !['owner', 'admin'].includes(member.role))
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    if (actor.personalTokenId) {
      await this.personalToken(sql, actor, memberLock);
      const settings = z
        .array(
          z.object({ enabled: z.union([z.boolean(), z.number(), z.bigint()]).transform(Boolean) }),
        )
        .parse(
          await sql.$queryRaw`SELECT developer_access_enabled AS enabled FROM tenant_settings WHERE tenant_id=${tenantId} ${memberLock}`,
        );
      if (!settings[0]?.enabled)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Developer access is disabled.');
    }
    return { tenant, member };
  }

  async project(
    actor: Actor,
    tenantId: string,
    projectId: string,
    options: ProjectOptions = {},
  ): Promise<ProjectContext> {
    // A consistent read transaction is not a write authorization lock. Writes
    // always retain shared protection until commit, even if protect:false was supplied.
    const protect = Boolean(options.write || options.exclusiveProject || options.protect);
    if (!protect) return this.readProject(actor, tenantId, projectId, options);
    const scope = await this.tenant(actor, tenantId, { tx: options.tx, protect });
    return this.protectedProject(actor, tenantId, projectId, scope, options);
  }

  async writeProjects(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectIds: readonly string[],
  ) {
    const scopes = new Map<string, ProjectContext>();
    const scope = await this.tenant(actor, tenantId, { tx });
    for (const projectId of [...new Set(projectIds)].sort()) {
      // Tenant, membership and developer settings are shared-locked for this transaction.
      // Expiration still advances while waiting for earlier project locks.
      if (scopes.size) {
        if (actor.personalTokenId) await this.personalToken(tx, actor, Prisma.sql`FOR SHARE`);
        else await this.account(actor, { tx });
      }
      scopes.set(
        projectId,
        await this.protectedProject(actor, tenantId, projectId, scope, { tx, write: true }),
      );
    }
    return scopes;
  }

  private async protectedProject(
    actor: Actor,
    tenantId: string,
    projectId: string,
    scope: TenantContext,
    options: ProjectOptions,
  ) {
    const sql = options.tx ?? this.db;
    const projectLock = options.exclusiveProject ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    const lock = options.tx ? projectLock : Prisma.empty;
    const [project] = z
      .array(projectSchema)
      .parse(
        await sql.$queryRaw`SELECT id,tenant_id AS tenantId,status,leader_id AS leaderId,version,name FROM projects WHERE id=${projectId} AND tenant_id=${tenantId} ${lock}`,
      );
    if (!project) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const memberLock = options.tx ? Prisma.sql`FOR SHARE` : Prisma.empty;
    const [membership] = z
      .array(memberSchema)
      .parse(
        await sql.$queryRaw`SELECT id,user_id AS userId,status,role FROM project_members WHERE project_id=${projectId} AND tenant_id=${tenantId} AND user_id=${actor.userId} ${memberLock}`,
      );
    return projectContext(actor, scope, project, membership, options);
  }

  /** One statement, current database state; never used for protected reads or writes.
   * LEFT JOINs retain missing-scope information so rejection precedence stays unchanged.
   * EXISTS validates the current credential without multiplying scope results.
   */
  private async readProject(
    actor: Actor,
    tenantId: string,
    projectId: string,
    options: ProjectOptions,
  ): Promise<ProjectContext> {
    const sql = options.tx ?? this.db;
    const credential = actor.personalTokenId
      ? Prisma.sql`EXISTS(SELECT 1 FROM personal_access_tokens s WHERE s.id=${actor.personalTokenId} AND s.user_id=u.id AND s.tenant_id=${actor.tenantId} AND s.user_token_version=${actor.tokenVersion} AND s.scope='developer' AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP(3))`
      : Prisma.sql`EXISTS(SELECT 1 FROM refresh_tokens s WHERE s.user_id=u.id AND s.family_id=${actor.sessionId} AND s.user_token_version=${actor.tokenVersion} AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP(3))`;
    const developerAccess = actor.personalTokenId
      ? Prisma.sql`(SELECT developer_access_enabled FROM tenant_settings WHERE tenant_id=t.id)`
      : Prisma.sql`NULL`;
    const [row] = z.array(readScopeSchema).parse(
      await sql.$queryRaw`
      SELECT JSON_OBJECT('id',u.id,'status',u.status,'tokenVersion',u.token_version,'platformRole',u.platform_role) AS account,
        ${credential} AS sessionActive,
        ${developerAccess} AS developerAccessEnabled,
        IF(t.id IS NULL,NULL,JSON_OBJECT('id',t.id,'name',t.name,'status',t.status,'ownerUserId',t.owner_user_id,'version',t.version)) AS tenant,
        IF(m.id IS NULL,NULL,JSON_OBJECT('id',m.id,'userId',m.user_id,'status',m.status,'role',m.role)) AS member,
        IF(p.id IS NULL,NULL,JSON_OBJECT('id',p.id,'tenantId',p.tenant_id,'status',p.status,'leaderId',p.leader_id,'version',p.version,'name',p.name)) AS project,
        IF(pm.id IS NULL,NULL,JSON_OBJECT('id',pm.id,'userId',pm.user_id,'status',pm.status,'role',pm.role)) AS membership
      FROM users u
      LEFT JOIN tenants t ON t.id=${tenantId}
      LEFT JOIN tenant_members m ON m.tenant_id=t.id AND m.user_id=u.id
      LEFT JOIN projects p ON p.id=${projectId} AND p.tenant_id=t.id
      LEFT JOIN project_members pm ON pm.project_id=p.id AND pm.tenant_id=t.id AND pm.user_id=u.id
      WHERE u.id=${actor.userId}`,
    );
    if (
      !row ||
      row.account.status !== 'active' ||
      row.account.tokenVersion !== actor.tokenVersion ||
      !row.sessionActive
    )
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    if (actor.tenantId !== tenantId) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    if (!row.tenant) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if (row.tenant.status !== 'active') throw new BusinessError(403, 'TENANT_DISABLED');
    if (!row.member || row.member.status !== 'active')
      throw new BusinessError(403, 'MEMBERSHIP_INACTIVE');
    if (actor.personalTokenId && !row.developerAccessEnabled)
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN, 'Developer access is disabled.');
    if (!row.project) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return projectContext(
      actor,
      { tenant: row.tenant, member: row.member },
      row.project,
      row.membership,
      options,
    );
  }
}
