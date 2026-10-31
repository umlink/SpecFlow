import { Prisma } from '@prisma/client';
import { z } from 'zod';

/** Keep the list's exact filters and read view. Only the measured slow priority-only
 * count is pinned: combined filters retain their potentially more selective indexes.
 */
export async function taskListCount(
  tx: Prisma.TransactionClient,
  where: Prisma.TasksWhereInput,
): Promise<number> {
  if (
    typeof where.tenantId !== 'string' ||
    typeof where.projectId !== 'string' ||
    typeof where.priority !== 'string' ||
    Object.keys(where).some((key) => !['tenantId', 'projectId', 'priority'].includes(key))
  )
    return tx.tasks.count({ where });
  // MySQL chose a row-reading index even after ANALYZE; the covering path was
  // measured separately. Do not include the page cursor in this population count.
  const [row] = z
    .tuple([
      z.object({
        total: z
          .union([z.bigint(), z.number()])
          .transform(Number)
          .pipe(z.number().int().nonnegative().safe()),
      }),
    ])
    .parse(
      await tx.$queryRaw`SELECT COUNT(*) AS total FROM tasks FORCE INDEX (idx_tasks_project_priority_updated) WHERE tenant_id=${where.tenantId} AND project_id=${where.projectId} AND priority=${where.priority}`,
    );
  return row.total;
}
