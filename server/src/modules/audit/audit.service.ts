import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import type { AuditQuery } from './dto/audit.dto.js';
const n = z.union([z.number(), z.bigint()]).transform(Number);
// Explicit metadata projection also protects old logs written before the current writer.
const allowedMetadata = new Set([
  'version',
  'fromStatus',
  'toStatus',
  'fromRole',
  'toRole',
  'changedFields',
  'count',
  'confirmed',
  'reasonCode',
  'providerId',
  'feature',
  'estimated',
  'timezone',
  'memberId',
  'projectId',
  'taskId',
  'requirementId',
  'sourceVersion',
  'dateRangeStart',
  'dateRangeEnd',
]);
function safeMetadata(value: unknown): Record<string, string | number | boolean | null> {
  const object = z.record(z.string(), z.unknown()).safeParse(value);
  if (!object.success) return {};
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(object.data)) {
    // Connection IDs are trace identifiers, never token material. Only known source
    // literals and UUIDs are projected so legacy metadata cannot expose arbitrary text.
    if (
      (key === 'source' && item === 'developer_assistant') ||
      (key === 'checksSource' && item === 'client_reported') ||
      (key === 'connectionTokenId' && z.uuid().safeParse(item).success)
    ) {
      safe[key] = typeof item === 'string' ? item : null;
      continue;
    }
    if (!allowedMetadata.has(key)) continue;
    if (
      item === null ||
      typeof item === 'number' ||
      typeof item === 'boolean' ||
      (typeof item === 'string' && item.length <= 200)
    )
      safe[key] = item;
  }
  return safe;
}
@Injectable()
export class AuditService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  async list(actor: Actor, tenantId: string | null, q: AuditQuery) {
    if (tenantId) await this.access.tenant(actor, tenantId, { manage: true });
    else if ((await this.access.account(actor)).platformRole !== 'platform_admin')
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    const binding = {
        actorId: actor.userId,
        tenantId,
        startAt: q.startAt ?? null,
        endAt: q.endAt ?? null,
        action: q.action ?? null,
        filterActorId: q.actorId ?? null,
      },
      cursor = decodeCursor(q.cursor, binding);
    const where = Prisma.sql`tenant_id <=> ${tenantId} ${q.startAt ? Prisma.sql`AND created_at>=${new Date(q.startAt)}` : Prisma.empty} ${q.endAt ? Prisma.sql`AND created_at<=${new Date(q.endAt)}` : Prisma.empty} ${q.action ? Prisma.sql`AND action=${q.action}` : Prisma.empty} ${q.actorId ? Prisma.sql`AND actor_user_id=${q.actorId}` : Prisma.empty}`;
    return this.db.$transaction(async (tx) => {
      const rows = z
        .array(
          z.object({
            id: z.string(),
            actorId: z.string().nullable(),
            action: z.string(),
            objectType: z.string(),
            objectId: z.string().nullable(),
            result: z.enum(['success', 'failure']),
            metadata: z.unknown(),
            createdAt: z.date(),
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ id,actor_user_id AS actorId,action,object_type AS objectType,object_id AS objectId,result,metadata,created_at AS createdAt FROM audit_logs WHERE ${where} ${cursor ? Prisma.sql`AND (created_at<${cursor.at} OR (created_at=${cursor.at} AND id<${cursor.id}))` : Prisma.empty} ORDER BY created_at DESC,id DESC LIMIT ${q.limit + 1}`,
        );
      const total =
        !cursor && rows.length <= q.limit
          ? rows.length
          : (z
              .array(z.object({ n }))
              .parse(
                await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS n FROM audit_logs WHERE ${where}`,
              )[0]?.n ?? 0);
      const visible = rows.slice(0, q.limit),
        last = visible.at(-1),
        hasMore = rows.length > q.limit;
      const actorIds = [...new Set(visible.flatMap((row) => (row.actorId ? [row.actorId] : [])))];
      const names = actorIds.length
        ? await tx.users.findMany({
            where: { id: { in: actorIds } },
            select: { id: true, displayName: true },
          })
        : [];
      const namesById = new Map(names.map((user) => [user.id, user.displayName]));
      const tables = [
        ['task', Prisma.sql`tasks`],
        ['requirement', Prisma.sql`requirements`],
        ['defect', Prisma.sql`defects`],
        ['iteration', Prisma.sql`iterations`],
        ['test_case', Prisma.sql`test_cases`],
      ] as const;
      const scopeQueries = tenantId
        ? tables.flatMap(([kind, table]) => {
            const ids = [
              ...new Set(
                visible.flatMap((row) =>
                  row.objectType === kind && row.objectId ? [row.objectId] : [],
                ),
              ),
            ];
            return ids.length
              ? [
                  Prisma.sql`SELECT id,project_id AS projectId,${kind} AS kind FROM ${table} WHERE tenant_id=${tenantId} AND id IN (${Prisma.join(ids)})`,
                ]
              : [];
          })
        : [];
      const scopes = scopeQueries.length
        ? z
            .array(z.object({ id: z.string(), projectId: z.string(), kind: z.string() }))
            .parse(await tx.$queryRaw`${Prisma.join(scopeQueries, ' UNION ALL ')}`)
        : [];
      const projectsByObject = new Map(
        scopes.map((scope) => [`${scope.kind}:${scope.id}`, scope.projectId]),
      );
      return {
        items: visible.map((row) => ({
          ...row,
          actorName: row.actorId ? (namesById.get(row.actorId) ?? null) : null,
          objectProjectId: projectsByObject.get(`${row.objectType}:${row.objectId}`) ?? null,
          metadata: safeMetadata(row.metadata),
          createdAt: row.createdAt.toISOString(),
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.createdAt, id: last.id }, binding) : null,
        },
      };
    });
  }
}
