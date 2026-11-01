import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { taskHourTotalsSql } from '../timesheets/timesheet-queries.js';
import { calendarDate } from '../../common/utils/calendar.js';
import {
  requirementUnfinishedStatusValues,
  taskTerminalStatusValues,
} from '../work-items/work-item-status.js';
const count = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const decimal = z.unknown().transform((value) => new Prisma.Decimal(String(value)));
const taskTerminalSql = Prisma.join(taskTerminalStatusValues);
const requirementUnfinishedSql = Prisma.join(requirementUnfinishedStatusValues);
const totalsSchema = z.object({
  completedCount: count,
  reopenedCount: count,
  inProgressCount: count,
  blockedCount: count,
  insufficientHistoryCount: count,
});
const itemSchema = z.object({
  id: z.string(),
  title: z.string(),
  priority: z.string().nullable(),
  statusAtPeriodEnd: z.string(),
  completedInPeriod: count.transform(Boolean),
  reopenedInPeriod: count.transform(Boolean),
  sourceDeleted: count.transform(Boolean),
});

// Two fixed domain tables; identifiers are never obtained from user input.
export async function reportProgress(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  kind: 'task' | 'requirement',
  range: { start: Date; endExclusive: Date; statsAsOf: Date },
) {
  const table = kind === 'task' ? Prisma.sql`tasks` : Prisma.sql`requirements`;
  const eventSource =
    kind === 'task'
      ? Prisma.sql`SELECT h.task_id AS objectId,h.id,h.from_status,h.to_status,h.created_at,h.task_version AS seq FROM task_status_history h WHERE h.tenant_id=${tenantId} AND h.project_id=${projectId}`
      : Prisma.sql`SELECT h.requirement_id AS objectId,h.id,h.from_status,h.to_status,h.created_at,0 AS seq FROM requirement_status_history h INNER JOIN requirements source ON source.id=h.requirement_id AND source.tenant_id=h.tenant_id WHERE h.tenant_id=${tenantId} AND source.project_id=${projectId}`;
  const reopened =
    kind === 'task'
      ? Prisma.sql`from_status IN (${taskTerminalSql}) AND to_status='todo'`
      : Prisma.sql`((from_status='done' AND to_status IN (${requirementUnfinishedSql})) OR (from_status='cancelled' AND to_status='draft'))`;
  const facts = Prisma.sql`WITH events AS (SELECT * FROM (${eventSource}) s WHERE created_at<${range.endExclusive} AND created_at<=${range.statsAsOf}), ranked AS (SELECT *,ROW_NUMBER() OVER(PARTITION BY objectId ORDER BY created_at DESC,seq DESC,id DESC) AS rn FROM events), flags AS (SELECT objectId,MAX(created_at>=${range.start} AND to_status='done') AS completed,MAX(created_at>=${range.start} AND (${reopened})) AS reopened FROM events GROUP BY objectId), facts AS (SELECT r.objectId AS id,COALESCE(t.title,'[已删除事项]') AS title,t.priority,r.to_status AS statusAtPeriodEnd,f.completed AS completedInPeriod,f.reopened AS reopenedInPeriod,t.id IS NULL AS sourceDeleted FROM ranked r INNER JOIN flags f ON f.objectId=r.objectId LEFT JOIN ${table} t ON t.id=r.objectId AND t.tenant_id=${tenantId} AND t.project_id=${projectId} WHERE r.rn=1)`;
  const [totals] = z
    .array(totalsSchema)
    .parse(
      await tx.$queryRaw`${facts} SELECT /*+ MAX_EXECUTION_TIME(2000) */ COALESCE(SUM(completedInPeriod),0) AS completedCount,COALESCE(SUM(reopenedInPeriod),0) AS reopenedCount,COALESCE(SUM(statusAtPeriodEnd='in_progress' AND sourceDeleted=0),0) AS inProgressCount,COALESCE(SUM(statusAtPeriodEnd='blocked' AND sourceDeleted=0),0) AS blockedCount,((SELECT COUNT(*) FROM ${table} t WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.created_at<${range.endExclusive} AND t.created_at<=${range.statsAsOf} AND NOT EXISTS(SELECT 1 FROM events e WHERE e.objectId=t.id)) + COALESCE(SUM(sourceDeleted=1 AND statusAtPeriodEnd IN ('in_progress','blocked')),0)) AS insufficientHistoryCount FROM facts`,
    );
  if (!totals) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
  const items = z
    .array(itemSchema)
    .parse(
      await tx.$queryRaw`${facts} SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM facts WHERE completedInPeriod=1 OR reopenedInPeriod=1 OR (statusAtPeriodEnd IN ('in_progress','blocked') AND sourceDeleted=0) ORDER BY COALESCE(priority,'P3'),id LIMIT 1001`,
    );
  if (items.length > 1000)
    throw new BusinessError(
      400,
      'AI_INPUT_TOO_LARGE',
      'Too many progress items; choose a smaller date range.',
    );
  return { ...totals, items };
}
export async function reportTime(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  range: { periodStart: string; periodEnd: string; statsAsOf: Date },
) {
  const [totals] = z
    .array(z.object({ total: decimal, active: decimal, nonTask: decimal, cancelled: decimal }))
    .parse(
      await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COALESCE(SUM(e.hours),0) AS total,COALESCE(SUM(CASE WHEN e.task_id IS NOT NULL AND t.status<>'cancelled' THEN e.hours ELSE 0 END),0) AS active,COALESCE(SUM(CASE WHEN e.task_id IS NULL THEN e.hours ELSE 0 END),0) AS nonTask,COALESCE(SUM(CASE WHEN t.status='cancelled' THEN e.hours ELSE 0 END),0) AS cancelled FROM time_entries e LEFT JOIN tasks t ON t.id=e.task_id AND t.tenant_id=e.tenant_id AND t.project_id=e.project_id WHERE e.tenant_id=${tenantId} AND e.project_id=${projectId} AND e.work_date>=${calendarDate(range.periodStart)} AND e.work_date<=${calendarDate(range.periodEnd)} AND e.created_at<=${range.statsAsOf}`,
    );
  if (!totals) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
  const cumulative = z
    .array(
      z.object({
        bucket: z.enum(['active', 'cancelled', 'unestimated']),
        taskCount: count,
        estimate: decimal,
        actual: decimal,
        deviation: decimal,
      }),
    )
    .parse(
      await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CASE WHEN t.status='cancelled' THEN 'cancelled' WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 'unestimated' ELSE 'active' END AS bucket,COUNT(*) AS taskCount,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN t.estimate_hours ELSE 0 END),0) AS estimate,COALESCE(SUM(h.actual),0) AS actual,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN COALESCE(h.actual,0)-t.estimate_hours ELSE 0 END),0) AS deviation FROM tasks t LEFT JOIN (${taskHourTotalsSql(tenantId, projectId)}) h ON h.task_id=t.id WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} GROUP BY bucket`,
    );
  const bucket = (name: string) => {
    const row = cumulative.find((item) => item.bucket === name);
    return {
      taskCount: row?.taskCount ?? 0,
      estimateHours: (row?.estimate ?? new Prisma.Decimal(0)).toFixed(2),
      actualHours: (row?.actual ?? new Prisma.Decimal(0)).toFixed(2),
      deviationHours: (row?.deviation ?? new Prisma.Decimal(0)).toFixed(2),
      deviationApplicable:
        name !== 'unestimated' && (row?.estimate ?? new Prisma.Decimal(0)).greaterThan(0),
    };
  };
  return {
    interval: {
      totalHours: totals.total.toFixed(2),
      taskHours: totals.active.toFixed(2),
      nonTaskHours: totals.nonTask.toFixed(2),
      cancelledTaskHours: totals.cancelled.toFixed(2),
    },
    cumulative: {
      label: '整个任务累计' as const,
      active: bucket('active'),
      cancelled: bucket('cancelled'),
      unestimated: bucket('unestimated'),
    },
  };
}
