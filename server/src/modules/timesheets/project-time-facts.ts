import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { calendarDate } from '../../common/utils/calendar.js';
import { entryTaskDimensionsSql, timeTaskDimensionsSql } from './time-task-dimensions.js';
import type { TimeTaskDimensions } from './time-task-dimensions.js';
const amount = z
  .union([z.string(), z.number(), z.instanceof(Prisma.Decimal)])
  .transform((value) => new Prisma.Decimal(value));
const count = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const rowSchema = z.object({
  bucket: z.enum(['active', 'cancelled', 'unestimated', 'nonTask']),
  taskCount: count,
  estimate: amount,
  actual: amount,
  deviation: amount,
  intervalHours: amount,
  intervalGroups: count,
});
export interface ProjectTimeRange extends TimeTaskDimensions {
  startDate: string;
  endDate: string;
  userId?: string;
  taskId?: string;
  statsAsOf?: Date;
}
/** Caller holds current project authorization. Aggregate each entry once, before joining tasks.
 * The project FK remained slower after ANALYZE on the measured 200k-entry fixture;
 * select the migrated covering index only when no user column needs row access.
 * taskEstimates is an optional, already-scoped aggregate SQL supplied by the dashboard
 * so task counts/estimates can share its transaction-local summary. Never client input.
 */
export function projectTimeFactsRowsSql(
  tenantId: string,
  projectId: string,
  range: ProjectTimeRange,
  member = false,
  taskEstimates?: Prisma.Sql,
): Prisma.Sql {
  if (!member)
    return Prisma.sql`
    SELECT /*+ MAX_EXECUTION_TIME(2000) */ bucket,SUM(taskCount) AS taskCount,SUM(estimate) AS estimate,SUM(actual) AS actual,SUM(deviation) AS deviation,SUM(intervalHours) AS intervalHours,SUM(intervalGroups) AS intervalGroups FROM (
      ${
        taskEstimates ??
        Prisma.sql`SELECT CASE WHEN t.status='cancelled' THEN 'cancelled' WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 'unestimated' ELSE 'active' END AS bucket,
        COUNT(*) AS taskCount,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN t.estimate_hours ELSE 0 END),0) AS estimate,0 AS actual,
        -COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN t.estimate_hours ELSE 0 END),0) AS deviation,0 AS intervalHours,0 AS intervalGroups
      FROM tasks t ${range.taskId ? Prisma.sql`FORCE INDEX (PRIMARY)` : Prisma.sql`FORCE INDEX (idx_tasks_project_status)`}
      WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} ${range.taskId ? Prisma.sql`AND t.id=${range.taskId}` : Prisma.empty} ${timeTaskDimensionsSql(range)} GROUP BY bucket`
      }
      UNION ALL
      SELECT CASE WHEN h.task_id IS NULL THEN 'nonTask' WHEN t.status='cancelled' THEN 'cancelled' WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 'unestimated' ELSE 'active' END,
        0,0,COALESCE(SUM(CASE WHEN h.task_id IS NULL THEN 0 ELSE h.actual END),0),COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN h.actual ELSE 0 END),0),
        COALESCE(SUM(h.intervalHours),0),SUM(CASE WHEN h.intervalRecords>0 THEN 1 ELSE 0 END)
      FROM project_hours h LEFT JOIN tasks t ON t.id=h.task_id
      WHERE h.task_id IS NULL OR (t.tenant_id=${tenantId} AND t.project_id=${projectId}) GROUP BY 1
    ) facts GROUP BY bucket`;
  return Prisma.sql`
 SELECT /*+ MAX_EXECUTION_TIME(2000) */ CASE WHEN t.status='cancelled' THEN 'cancelled' WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 'unestimated' ELSE 'active' END AS bucket,
  COUNT(*) AS taskCount,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN t.estimate_hours ELSE 0 END),0) AS estimate,
  COALESCE(SUM(h.actual),0) AS actual,
  COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN COALESCE(h.actual,0)-t.estimate_hours ELSE 0 END),0) AS deviation,
  COALESCE(SUM(h.intervalHours),0) AS intervalHours,
  SUM(CASE WHEN h.intervalRecords>0 THEN 1 ELSE 0 END) AS intervalGroups
 FROM ${member ? Prisma.sql`project_hours h INNER JOIN tasks t ON t.id=h.task_id` : Prisma.sql`tasks t LEFT JOIN project_hours h ON h.task_id=t.id`}
 WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId}
  ${range.taskId ? Prisma.sql`AND t.id=${range.taskId}` : Prisma.empty}
 GROUP BY bucket
 UNION ALL
 SELECT 'nonTask',0,0,0,0,intervalHours,CASE WHEN intervalRecords>0 THEN 1 ELSE 0 END
 FROM project_hours WHERE task_id IS NULL`;
}
export function projectHoursSql(
  tenantId: string,
  projectId: string,
  range: ProjectTimeRange,
): Prisma.Sql {
  const dateInterval = Prisma.sql`e.work_date>=${calendarDate(range.startDate)} AND e.work_date<=${calendarDate(range.endDate)}`;
  return Prisma.sql`
    SELECT e.task_id,SUM(e.hours) AS actual,
      SUM(CASE WHEN ${dateInterval} THEN e.hours ELSE 0 END) AS intervalHours,
      SUM(CASE WHEN ${dateInterval} THEN 1 ELSE 0 END) AS intervalRecords
    FROM time_entries e FORCE INDEX (idx_te_project_task_hours)
    WHERE e.tenant_id=${tenantId} AND e.project_id=${projectId}
      ${range.taskId ? Prisma.sql`AND e.task_id=${range.taskId}` : Prisma.empty}
      ${entryTaskDimensionsSql(tenantId, projectId, Prisma.sql`e.task_id`, range)}
      ${range.statsAsOf ? Prisma.sql`AND e.created_at<=${range.statsAsOf}` : Prisma.empty}
    GROUP BY e.task_id
  `;
}
export function projectTimeFactsSql(
  tenantId: string,
  projectId: string,
  range: ProjectTimeRange,
): Prisma.Sql {
  const dateInterval = Prisma.sql`e.work_date>=${calendarDate(range.startDate)} AND e.work_date<=${calendarDate(range.endDate)}`;
  if (range.userId)
    return Prisma.sql`WITH member_hours AS (
    SELECT e.task_id,SUM(CASE WHEN ${dateInterval} THEN e.hours ELSE 0 END) AS intervalHours,
      SUM(CASE WHEN ${dateInterval} THEN 1 ELSE 0 END) AS intervalRecords
    FROM time_entries e FORCE INDEX (idx_te_project_user_date)
    WHERE e.tenant_id=${tenantId} AND e.project_id=${projectId} AND e.user_id=${range.userId}
      ${range.taskId ? Prisma.sql`AND e.task_id=${range.taskId}` : Prisma.empty}
      ${entryTaskDimensionsSql(tenantId, projectId, Prisma.sql`e.task_id`, range)}
      ${range.statsAsOf ? Prisma.sql`AND e.created_at<=${range.statsAsOf}` : Prisma.empty}
    GROUP BY e.task_id
  ), project_hours AS (
    SELECT e.task_id,SUM(e.hours) AS actual,MAX(m.intervalHours) AS intervalHours,MAX(m.intervalRecords) AS intervalRecords
    FROM member_hours m INNER JOIN time_entries e FORCE INDEX (idx_te_project_task_hours)
      ON e.task_id=m.task_id AND e.tenant_id=${tenantId} AND e.project_id=${projectId}
    WHERE m.task_id IS NOT NULL ${range.statsAsOf ? Prisma.sql`AND e.created_at<=${range.statsAsOf}` : Prisma.empty}
    GROUP BY e.task_id
    UNION ALL SELECT NULL,0,intervalHours,intervalRecords FROM member_hours WHERE task_id IS NULL
  ) ${projectTimeFactsRowsSql(tenantId, projectId, range, true)}`;
  return Prisma.sql`WITH project_hours AS (${projectHoursSql(tenantId, projectId, range)}) ${projectTimeFactsRowsSql(tenantId, projectId, range)}`;
}
export async function projectTimeFacts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  range: ProjectTimeRange,
) {
  return mapProjectTimeFacts(await tx.$queryRaw(projectTimeFactsSql(tenantId, projectId, range)));
}
export function mapProjectTimeFacts(input: unknown) {
  const rows = z.array(rowSchema).parse(input);
  const zero = () => new Prisma.Decimal(0);
  const bucket = (name: 'active' | 'cancelled' | 'unestimated') => {
    const row = rows.find((row) => row.bucket === name);
    return {
      taskCount: row?.taskCount ?? 0,
      estimateHours: (row?.estimate ?? zero()).toFixed(2),
      actualHours: (row?.actual ?? zero()).toFixed(2),
      deviationHours: (row?.deviation ?? zero()).toFixed(2),
      deviationApplicable: name !== 'unestimated' && (row?.estimate ?? zero()).gt(0),
    };
  };
  const interval = (name: string) =>
    rows.find((row) => row.bucket === name)?.intervalHours ?? zero();
  return {
    interval: {
      totalHours: rows.reduce((total, row) => total.plus(row.intervalHours), zero()).toFixed(2),
      taskHours: interval('active').plus(interval('unestimated')).toFixed(2),
      nonTaskHours: interval('nonTask').toFixed(2),
      cancelledTaskHours: interval('cancelled').toFixed(2),
    },
    cumulative: {
      label: '整个任务累计' as const,
      active: bucket('active'),
      cancelled: bucket('cancelled'),
      unestimated: bucket('unestimated'),
    },
    taskGroupCount: rows.reduce((n, row) => n + row.intervalGroups, 0),
  };
}
