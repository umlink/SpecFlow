import { Prisma } from '@prisma/client';

export type TimeTaskDimensions = { requirementId?: string; iterationId?: string };

export function timeTaskDimensionsSql({ requirementId, iterationId }: TimeTaskDimensions) {
  return Prisma.sql`${requirementId ? Prisma.sql`AND t.requirement_id=${requirementId}` : Prisma.empty} ${iterationId ? Prisma.sql`AND t.iteration_id=${iterationId}` : Prisma.empty}`;
}

export function entryTaskDimensionsSql(
  tenantId: string,
  projectId: string,
  taskIdColumn: Prisma.Sql,
  filters: TimeTaskDimensions,
) {
  if (!filters.requirementId && !filters.iterationId) return Prisma.empty;
  return Prisma.sql`AND EXISTS (SELECT 1 FROM tasks t WHERE t.id=${taskIdColumn} AND t.tenant_id=${tenantId} AND t.project_id=${projectId} ${timeTaskDimensionsSql(filters)})`;
}
