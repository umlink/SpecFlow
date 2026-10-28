import { Prisma } from '@prisma/client';
import { calendarDate } from '../../common/utils/calendar.js';

// Caller owns current scope/closing locks. This helper never grants authorization
// and does not turn the date range into exclusive iteration ownership.
export async function taskHoursInRange(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  taskIds: readonly string[],
  range: { startDate: string; endDate: string; statsAsOf: Date },
): Promise<Map<string, string>> {
  const result = new Map(taskIds.map((id) => [id, '0.00']));
  if (!taskIds.length) return result;
  const rows = await tx.timeEntries.groupBy({
    by: ['taskId'],
    where: {
      tenantId,
      projectId,
      taskId: { in: [...taskIds] },
      workDate: { gte: calendarDate(range.startDate), lte: calendarDate(range.endDate) },
      createdAt: { lte: range.statsAsOf },
    },
    _sum: { hours: true },
  });
  for (const row of rows)
    if (row.taskId) result.set(row.taskId, (row._sum.hours ?? new Prisma.Decimal(0)).toFixed(2));
  return result;
}

/** Shared whole-task cumulative basis; the caller adds status/selection rules. */
export function taskHourTotalsSql(tenantId: string, projectId: string): Prisma.Sql {
  return Prisma.sql`SELECT task_id,SUM(hours) AS actual FROM time_entries FORCE INDEX (idx_te_project_task_hours) WHERE tenant_id=${tenantId} AND project_id=${projectId} AND task_id IS NOT NULL GROUP BY task_id`;
}
