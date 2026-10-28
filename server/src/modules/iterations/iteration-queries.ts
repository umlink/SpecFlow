import { Prisma } from '@prisma/client';
import { Temporal } from '@js-temporal/polyfill';
import { z } from 'zod';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { BusinessError } from '../../common/errors/business-error.js';
type Tx = Prisma.TransactionClient;
const taskRow = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  version: z.union([z.number(), z.bigint()]).transform(Number),
  estimate: z.instanceof(Prisma.Decimal).nullable(),
  actual: z.instanceof(Prisma.Decimal),
});
const reqRow = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  version: z.union([z.number(), z.bigint()]).transform(Number),
});
export async function iterationContext(
  tx: Tx,
  tenantId: string,
  projectId: string,
  iteration: { id: string; actualStartedAt: Date | null },
  statsAsOf: Date,
) {
  if (!iteration.actualStartedAt) throw new BusinessError(409, 'STATE_CONFLICT');
  const { timezone } = await tx.tenantSettings.findUniqueOrThrow({
    where: { tenantId },
    select: { timezone: true },
  });
  const startDate = todayIn(timezone, iteration.actualStartedAt),
    endDate = todayIn(timezone, statsAsOf);
  const tasks = z.array(taskRow).parse(
    await tx.$queryRaw`
 SELECT /*+ MAX_EXECUTION_TIME(2000) */ t.id,t.title,t.status,t.version,t.estimate_hours AS estimate,COALESCE(a.actual,0.00) AS actual FROM tasks t
 LEFT JOIN (SELECT task_id,SUM(hours) actual FROM time_entries WHERE tenant_id=${tenantId} AND project_id=${projectId} AND work_date BETWEEN ${calendarDate(startDate)} AND ${calendarDate(endDate)} AND created_at<=${statsAsOf} GROUP BY task_id) a ON a.task_id=t.id
 WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${iteration.id} ORDER BY t.id`,
  );
  const requirements = z
    .array(reqRow)
    .parse(
      await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ id,title,status,version FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND iteration_id=${iteration.id} ORDER BY id`,
    );
  const taskItems = tasks.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    version: row.version,
    estimateHours: row.estimate?.toFixed(2) ?? null,
    actualHours: row.actual.toFixed(2),
  }));
  let estimate = new Prisma.Decimal(0),
    actual = new Prisma.Decimal(0),
    cancelledActual = new Prisma.Decimal(0);
  for (const row of tasks) {
    if (row.status === 'cancelled') cancelledActual = cancelledActual.plus(row.actual);
    else {
      estimate = estimate.plus(row.estimate ?? 0);
      actual = actual.plus(row.actual);
    }
  }
  const counts = {
    taskCount: tasks.length,
    completedCount: tasks.filter((row) => row.status === 'done').length,
    cancelledCount: tasks.filter((row) => row.status === 'cancelled').length,
    remainingCount: tasks.filter((row) => ['todo', 'in_progress', 'blocked'].includes(row.status))
      .length,
    unestimatedCount: tasks.filter((row) => row.status !== 'cancelled' && !row.estimate).length,
    requirementCount: requirements.length,
    completedRequirementCount: requirements.filter((row) => row.status === 'done').length,
    cancelledRequirementCount: requirements.filter((row) => row.status === 'cancelled').length,
    remainingRequirementCount: requirements.filter((row) =>
      ['draft', 'confirmed', 'in_progress'].includes(row.status),
    ).length,
  };
  const denominator = counts.requirementCount - counts.cancelledRequirementCount;
  const summary = {
    ...counts,
    requirementCompletionRate: denominator
      ? new Prisma.Decimal(counts.completedRequirementCount).div(denominator).toFixed(4)
      : null,
    estimateHours: estimate.toFixed(2),
    actualHours: actual.toFixed(2),
    cancelledActualHours: cancelledActual.toFixed(2),
    timeBasis: 'task_work_date_range' as const,
    dateRange: { startDate, endDate },
    statsAsOf: statsAsOf.toISOString(),
    nonExclusive: true as const,
    timezone,
  };
  // The confirmation hash excludes the ticking wall clock but includes every source
  // version and all values that affect the snapshot, plus the calendar coverage.
  const summaryHash = requestHash({
    tasks: taskItems,
    requirements,
    summary: { ...summary, statsAsOf: null },
  });
  return { summaryHash, summary, tasks: taskItems, requirements };
}
const numberValue = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number);
function midnight(value: string, timezone: string) {
  return new Date(
    Number(
      Temporal.PlainDate.from(value).toZonedDateTime({ timeZone: timezone, plainTime: '00:00' })
        .epochMilliseconds,
    ),
  );
}
export async function iterationBurndown(
  tx: Tx,
  tenantId: string,
  projectId: string,
  iteration: { id: string; actualStartedAt: Date | null; plannedEndDate: Date },
  statsAsOf: Date,
  timezone: string,
) {
  if (!iteration.actualStartedAt)
    return {
      unit: 'tasks' as const,
      historyInsufficient: false,
      plannedOverdue: false,
      points: [],
      idealPoints: [],
    };
  const start = todayIn(timezone, iteration.actualStartedAt),
    end = todayIn(timezone, statsAsOf),
    plannedEnd = iteration.plannedEndDate.toISOString().slice(0, 10);
  const daySpan = (value: string) =>
    (calendarDate(value).getTime() - calendarDate(start).getTime()) / 86400000;
  if (daySpan(end) >= 3660 || daySpan(plannedEnd) >= 3660)
    throw new BusinessError(
      400,
      'FIELD_VALIDATION',
      'Burndown exceeds the 3660-day point budget; adjust the planned dates.',
    );
  const days: string[] = [];
  for (
    let date = Temporal.PlainDate.from(start);
    Temporal.PlainDate.compare(date, Temporal.PlainDate.from(end)) <= 0;
    date = date.add({ days: 1 })
  )
    days.push(date.toString());
  const bounds = Prisma.join(
    days.map(
      (date) =>
        Prisma.sql`SELECT ${date} AS day,${midnight(date, timezone)} AS start_at,${midnight(Temporal.PlainDate.from(date).add({ days: 1 }).toString(), timezone)} AS end_at`,
    ),
    ' UNION ALL ',
  );
  const members = Prisma.sql`SELECT DISTINCT task_id FROM iteration_scope_events WHERE tenant_id=${tenantId} AND iteration_id=${iteration.id} AND object_type='task'`;
  const [missing] = z
    .array(z.object({ count: numberValue }))
    .parse(
      await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS count FROM (SELECT t.id FROM tasks t WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${iteration.id} AND NOT EXISTS(SELECT 1 FROM iteration_scope_events e WHERE e.tenant_id=${tenantId} AND e.iteration_id=${iteration.id} AND e.task_id=t.id) UNION SELECT m.task_id FROM (${members}) m WHERE NOT EXISTS(SELECT 1 FROM task_status_history h WHERE h.tenant_id=${tenantId} AND h.task_id=m.task_id)) absent`,
    );
  if (missing && missing.count > 0)
    return {
      unit: 'tasks' as const,
      historyInsufficient: true,
      plannedOverdue: start > plannedEnd,
      points: days.map((date) => ({ date, remaining: null })),
      idealPoints: [],
    };
  // Scope changes contribute only when the task is executable at that instant.
  // Status changes contribute only while the latest scope event is an addition.
  // Queries aggregate event deltas in MySQL; no per-task history queries or event
  // arrays are loaded into the application, including physically deleted tasks.
  const scopeDeltas = Prisma.sql`SELECT e.created_at AS at,e.effective_date AS effective_date,
 ((e.event_type IN ('added','reopened'))-COALESCE((SELECT p.event_type IN ('added','reopened') FROM iteration_scope_events p WHERE p.tenant_id=e.tenant_id AND p.iteration_id=e.iteration_id AND p.task_id=e.task_id AND (p.created_at<e.created_at OR (p.created_at=e.created_at AND p.id<e.id)) ORDER BY p.created_at DESC,p.id DESC LIMIT 1),0))*
 COALESCE((SELECT h.to_status IN ('todo','in_progress','blocked') FROM task_status_history h WHERE h.tenant_id=e.tenant_id AND h.task_id=e.task_id AND (h.created_at<e.created_at OR (h.created_at=e.created_at AND h.id<=e.id)) ORDER BY h.created_at DESC,h.id DESC LIMIT 1),0) AS delta
 FROM iteration_scope_events e WHERE e.tenant_id=${tenantId} AND e.iteration_id=${iteration.id} AND e.object_type='task' AND e.created_at<=${statsAsOf}`;
  const statusDeltas = Prisma.sql`SELECT h.created_at AS at,JSON_UNQUOTE(JSON_EXTRACT(h.metadata,'$.effectiveDate')) AS effective_date,((h.to_status IN ('todo','in_progress','blocked'))-COALESCE(h.from_status IN ('todo','in_progress','blocked'),0))*COALESCE((SELECT e.event_type IN ('added','reopened') FROM iteration_scope_events e WHERE e.tenant_id=h.tenant_id AND e.iteration_id=${iteration.id} AND e.task_id=h.task_id AND (e.created_at<h.created_at OR (e.created_at=h.created_at AND e.id<=h.id)) ORDER BY e.created_at DESC,e.id DESC LIMIT 1),0) AS delta FROM task_status_history h INNER JOIN (${members}) m ON m.task_id=h.task_id WHERE h.tenant_id=${tenantId} AND h.project_id=${projectId} AND h.created_at<=${statsAsOf}`;
  const changes = Prisma.sql`${scopeDeltas} UNION ALL ${statusDeltas}`;
  const rows = z
    .array(z.object({ day: z.string().nullable(), delta: numberValue, initial: numberValue }))
    .parse(
      await tx.$queryRaw`
 WITH bounds AS (${bounds}), changes AS (${changes})
 SELECT /*+ MAX_EXECUTION_TIME(2000) */ b.day,COALESCE(SUM(c.delta),0) AS delta,COALESCE(SUM(IF(c.at<=${iteration.actualStartedAt},c.delta,0)),0) AS initial
 FROM changes c LEFT JOIN bounds b ON (c.effective_date IS NOT NULL AND c.effective_date=b.day) OR (c.effective_date IS NULL AND c.at>=b.start_at AND c.at<b.end_at) WHERE c.effective_date IS NULL OR c.effective_date<=${end} GROUP BY b.day`,
    );
  const buckets = new Map(rows.map((row) => [row.day, row.delta]));
  let remaining = buckets.get(null) ?? 0;
  const points = days.map((date) => {
    remaining += buckets.get(date) ?? 0;
    return { date, remaining };
  });
  if (points.some((point) => point.remaining < 0))
    return {
      unit: 'tasks' as const,
      historyInsufficient: true,
      plannedOverdue: start > plannedEnd,
      points: days.map((date) => ({ date, remaining: null })),
      idealPoints: [],
    };
  const initial = rows.reduce((sum, row) => sum + row.initial, 0),
    dayMs = 86400000,
    span = (calendarDate(plannedEnd).getTime() - calendarDate(start).getTime()) / dayMs;
  const idealDates: string[] = [];
  const lastIdeal = plannedEnd > start ? plannedEnd : start;
  for (
    let date = Temporal.PlainDate.from(start);
    Temporal.PlainDate.compare(date, Temporal.PlainDate.from(lastIdeal)) <= 0;
    date = date.add({ days: 1 })
  )
    idealDates.push(date.toString());
  return {
    unit: 'tasks' as const,
    historyInsufficient: false,
    plannedOverdue: start > plannedEnd,
    points,
    idealPoints: idealDates.map((date) => ({
      date,
      remaining:
        span <= 0
          ? 0
          : Number(
              new Prisma.Decimal(initial)
                .mul(
                  Math.max(
                    0,
                    (calendarDate(plannedEnd).getTime() - calendarDate(date).getTime()) / dayMs,
                  ),
                )
                .div(span)
                .toFixed(4),
            ),
    })),
  };
}

// Detail statistics aggregate in SQL; reading an iteration does not materialize
// its full close-preview task/version collection in application memory.
export async function iterationStatistics(
  tx: Tx,
  tenantId: string,
  projectId: string,
  iteration: { id: string; actualStartedAt: Date | null },
  statsAsOf: Date,
) {
  const { timezone } = await tx.tenantSettings.findUniqueOrThrow({
    where: { tenantId },
    select: { timezone: true },
  });
  if (!iteration.actualStartedAt) {
    const [tasks, reqs] = await Promise.all([
      tx.tasks.groupBy({
        by: ['status'],
        where: { tenantId, projectId, iterationId: iteration.id },
        _count: { _all: true, estimateHours: true },
        _sum: { estimateHours: true },
      }),
      tx.requirements.groupBy({
        by: ['status'],
        where: { tenantId, projectId, iterationId: iteration.id },
        _count: true,
      }),
    ]);
    const taskCount = tasks.reduce((sum, row) => sum + row._count._all, 0),
      completedCount = tasks.find((row) => row.status === 'done')?._count._all ?? 0,
      cancelledCount = tasks.find((row) => row.status === 'cancelled')?._count._all ?? 0;
    const requirementCount = reqs.reduce((sum, row) => sum + row._count, 0),
      completedRequirementCount = reqs.find((row) => row.status === 'done')?._count ?? 0,
      cancelledRequirementCount = reqs.find((row) => row.status === 'cancelled')?._count ?? 0;
    const valid = tasks.filter((row) => row.status !== 'cancelled');
    return {
      taskCount,
      completedCount,
      cancelledCount,
      remainingCount: taskCount - completedCount - cancelledCount,
      unestimatedCount: valid.reduce(
        (sum, row) => sum + row._count._all - row._count.estimateHours,
        0,
      ),
      requirementCount,
      completedRequirementCount,
      cancelledRequirementCount,
      remainingRequirementCount:
        requirementCount - completedRequirementCount - cancelledRequirementCount,
      requirementCompletionRate:
        requirementCount === cancelledRequirementCount
          ? null
          : new Prisma.Decimal(completedRequirementCount)
              .div(requirementCount - cancelledRequirementCount)
              .toFixed(4),
      estimateHours: valid
        .reduce((sum, row) => sum.plus(row._sum.estimateHours ?? 0), new Prisma.Decimal(0))
        .toFixed(2),
      actualHours: null,
      cancelledActualHours: null,
      timeBasis: null,
      dateRange: null,
      statsAsOf: statsAsOf.toISOString(),
      nonExclusive: true as const,
      timezone,
    };
  }
  const startDate = todayIn(timezone, iteration.actualStartedAt),
    endDate = todayIn(timezone, statsAsOf);
  const groups = z
    .array(
      z.object({
        status: z.string(),
        count: numberValue,
        unestimated: numberValue,
        estimate: z.instanceof(Prisma.Decimal),
        actual: z.instanceof(Prisma.Decimal),
      }),
    )
    .parse(
      await tx.$queryRaw`
 SELECT /*+ MAX_EXECUTION_TIME(2000) */ t.status,COUNT(*) AS count,SUM(t.estimate_hours IS NULL) AS unestimated,COALESCE(SUM(t.estimate_hours),0.00) AS estimate,COALESCE(SUM(a.actual),0.00) AS actual FROM tasks t LEFT JOIN
 (SELECT task_id,SUM(hours) AS actual FROM time_entries WHERE tenant_id=${tenantId} AND project_id=${projectId} AND work_date BETWEEN ${calendarDate(startDate)} AND ${calendarDate(endDate)} AND created_at<=${statsAsOf} GROUP BY task_id) a ON a.task_id=t.id WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.iteration_id=${iteration.id} GROUP BY t.status`,
    );
  const reqs = await tx.requirements.groupBy({
    by: ['status'],
    where: { tenantId, projectId, iterationId: iteration.id },
    _count: true,
  });
  const taskCount = groups.reduce((sum, row) => sum + row.count, 0),
    completedCount = groups.find((row) => row.status === 'done')?.count ?? 0,
    cancelledCount = groups.find((row) => row.status === 'cancelled')?.count ?? 0,
    remainingCount = taskCount - completedCount - cancelledCount;
  const requirementCount = reqs.reduce((sum, row) => sum + row._count, 0),
    completedRequirementCount = reqs.find((row) => row.status === 'done')?._count ?? 0,
    cancelledRequirementCount = reqs.find((row) => row.status === 'cancelled')?._count ?? 0;
  const valid = groups.filter((row) => row.status !== 'cancelled'),
    sum = (field: 'actual' | 'estimate') =>
      valid.reduce((total, row) => total.plus(row[field]), new Prisma.Decimal(0)).toFixed(2);
  return {
    taskCount,
    completedCount,
    cancelledCount,
    remainingCount,
    unestimatedCount: valid.reduce((sum, row) => sum + row.unestimated, 0),
    requirementCount,
    completedRequirementCount,
    cancelledRequirementCount,
    remainingRequirementCount:
      requirementCount - completedRequirementCount - cancelledRequirementCount,
    requirementCompletionRate:
      requirementCount === cancelledRequirementCount
        ? null
        : new Prisma.Decimal(completedRequirementCount)
            .div(requirementCount - cancelledRequirementCount)
            .toFixed(4),
    estimateHours: sum('estimate'),
    actualHours: sum('actual'),
    cancelledActualHours:
      groups.find((row) => row.status === 'cancelled')?.actual.toFixed(2) ?? '0.00',
    timeBasis: 'task_work_date_range' as const,
    dateRange: { startDate, endDate },
    statsAsOf: statsAsOf.toISOString(),
    nonExclusive: true as const,
    timezone,
  };
}
