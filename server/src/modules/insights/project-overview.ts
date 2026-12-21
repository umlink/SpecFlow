import { taskExecutionStatusValues } from '../work-items/work-item-status.js';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import {
  overviewResponseSchema,
  overviewWorkloadSchema,
  overviewDelaysSchema,
  overviewTasksSchema,
} from './dto/project-overview.dto.js';
import type {
  OverviewQuery,
  OverviewPageQuery,
  OverviewDelayQuery,
} from './dto/project-overview.dto.js';

const n = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const amount = z
  .union([z.string(), z.number(), z.instanceof(Prisma.Decimal)])
  .transform((value) => new Prisma.Decimal(value));
const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const compareId = (left: string | null, right: string | null) =>
  left === right ? 0 : left === null ? -1 : right === null ? 1 : left < right ? -1 : 1;

// SQL fragments only; each endpoint executes queries for its own module.
function scopeSql(tenantId: string, projectId: string, query: OverviewQuery) {
  const iterationFilter = (column: Prisma.Sql) =>
    query.iteration === 'unplanned'
      ? Prisma.sql`AND ${column} IS NULL`
      : query.iteration
        ? Prisma.sql`AND ${column}=${query.iteration}`
        : Prisma.empty;
  const ownerFilter = (column: Prisma.Sql) =>
    query.assignee === 'unassigned'
      ? Prisma.sql`AND ${column} IS NULL`
      : query.assignee
        ? Prisma.sql`AND ${column}=${query.assignee}`
        : Prisma.empty;
  const taskWhere = Prisma.sql`WHERE t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.status<>'cancelled' ${iterationFilter(Prisma.sql`t.iteration_id`)} ${ownerFilter(Prisma.sql`t.assignee_id`)}`;
  const tasks = Prisma.sql`SELECT t.id,t.status,t.assignee_id,t.iteration_id,t.due_date FROM tasks t ${taskWhere}`;
  const members = Prisma.sql`SELECT pm.user_id FROM project_members pm INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id AND tm.status='active'
    INNER JOIN users u ON u.id=pm.user_id AND u.status='active' WHERE pm.tenant_id=${tenantId} AND pm.project_id=${projectId} AND pm.status='active'`;

  return { tasks, taskWhere, members, ownerFilter, iterationFilter };
}
export async function overviewSummary(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  timezone: string,
  query: OverviewQuery,
  scope: z.infer<typeof overviewResponseSchema>['scope'],
) {
  const { tasks, members, iterationFilter, ownerFilter } = scopeSql(tenantId, projectId, query);
  const now = new Date();
  const project = await tx.projects.findFirstOrThrow({
    where: { tenantId, id: projectId },
    select: {
      id: true,
      key: true,
      name: true,
      status: true,
      description: true,
      startDate: true,
      endDate: true,
      leaderIdRelation: { select: { id: true, displayName: true } },
    },
  });
  const totals = z
    .object({ requirements: n, iterations: n, tasks: n, members: n, cumulativeHours: amount })
    .parse(
      (
        await tx.$queryRaw<unknown[]>`
    WITH scoped_tasks AS (${tasks}) SELECT /*+ MAX_EXECUTION_TIME(2000) */
    (SELECT COUNT(*) FROM requirements r WHERE r.tenant_id=${tenantId} AND r.project_id=${projectId} AND r.status<>'cancelled' ${iterationFilter(Prisma.sql`r.iteration_id`)} ${ownerFilter(Prisma.sql`r.assignee_id`)}) AS requirements,
    (SELECT COUNT(*) FROM iterations i WHERE i.tenant_id=${tenantId} AND i.project_id=${projectId} ${query.iteration === 'unplanned' ? Prisma.sql`AND FALSE` : query.iteration ? Prisma.sql`AND i.id=${query.iteration}` : Prisma.empty}) AS iterations,
    (SELECT COUNT(*) FROM scoped_tasks) AS tasks,
    (SELECT COUNT(*) FROM (${members}) members) AS members,
    (SELECT COALESCE(SUM(e.hours),0) FROM time_entries e LEFT JOIN scoped_tasks t ON t.id=e.task_id WHERE e.tenant_id=${tenantId} AND e.project_id=${projectId}
      AND (t.id IS NOT NULL OR (e.task_id IS NULL ${query.iteration || query.assignee === 'unassigned' ? Prisma.sql`AND FALSE` : Prisma.empty} ${query.assignee && query.assignee !== 'unassigned' ? Prisma.sql`AND e.user_id=${query.assignee}` : Prisma.empty}))) AS cumulativeHours`
      )[0],
    );

  return overviewResponseSchema.parse({
    projectId,
    dataAsOf: now.toISOString(),
    timezone,
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      status: project.status,
      description: project.description,
      leader: project.leaderIdRelation,
      startDate: day(project.startDate),
      endDate: day(project.endDate),
    },
    scope,
    totals: { ...totals, cumulativeHours: totals.cumulativeHours.toFixed(2) },
  });
}
export async function overviewWorkload(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  timezone: string,
  query: OverviewPageQuery,
) {
  const { taskWhere, members, ownerFilter } = scopeSql(tenantId, projectId, query);
  // The risk index covers the default load scan; an iteration selection uses its narrower index.
  const loadIndex = query.iteration
    ? Prisma.sql`FORCE INDEX (idx_tasks_project_iteration)`
    : Prisma.sql`FORCE INDEX (idx_tasks_project_risk)`;
  const tasks = Prisma.sql`SELECT t.id,t.status,t.assignee_id,t.due_date FROM tasks t ${loadIndex} ${taskWhere}`;
  const today = calendarDate(todayIn(timezone));
  const loadRows = z
    .array(
      z.object({
        userId: z.string().nullable(),
        displayName: z.string(),
        activeMember: n,
        taskCount: n,
        inProgress: n,
        blocked: n,
        overdue: n,
        total: n,
      }),
    )
    .parse(
      await tx.$queryRaw`
    WITH scoped_tasks AS (${tasks}), active_members AS (${members}), task_load AS (
      SELECT assignee_id AS userId,COUNT(*) AS taskCount,SUM(status='in_progress') AS inProgress,SUM(status='blocked') AS blocked,COALESCE(SUM(due_date<${today}),0) AS overdue
      FROM scoped_tasks WHERE status IN (${Prisma.join(taskExecutionStatusValues)}) GROUP BY assignee_id
    ), candidates AS (
      SELECT user_id AS userId FROM active_members UNION SELECT userId FROM task_load
    ), load_facts AS (
      SELECT c.userId,COALESCE(u.display_name,'未分配') AS displayName,IF(m.user_id IS NULL,0,1) AS activeMember,
      COALESCE(l.taskCount,0) AS taskCount,COALESCE(l.inProgress,0) AS inProgress,COALESCE(l.blocked,0) AS blocked,COALESCE(l.overdue,0) AS overdue
      FROM candidates c LEFT JOIN users u ON u.id=c.userId LEFT JOIN active_members m ON m.user_id=c.userId
      LEFT JOIN task_load l ON l.userId<=>c.userId
      WHERE 1=1 ${ownerFilter(Prisma.sql`c.userId`)}
    ), selected AS (SELECT * FROM load_facts ORDER BY taskCount DESC,userId LIMIT ${query.limit} OFFSET ${query.offset})
    SELECT /*+ MAX_EXECUTION_TIME(2000) */ s.userId,COALESCE(s.displayName,'') AS displayName,
      COALESCE(s.activeMember,0) AS activeMember,COALESCE(s.taskCount,0) AS taskCount,
      COALESCE(s.inProgress,0) AS inProgress,COALESCE(s.blocked,0) AS blocked,COALESCE(s.overdue,0) AS overdue,totals.total
    FROM (SELECT COUNT(*) AS total FROM load_facts) totals LEFT JOIN selected s ON TRUE`,
    );
  const loadTotal = Math.max(0, ...loadRows.map((row) => row.total));
  // Sentinel retains an exact count when an offset no longer has any rows.
  const visibleLoad = loadRows.filter((row) => row.displayName !== '');

  return overviewWorkloadSchema.parse({
    items: visibleLoad
      .sort((a, b) => b.taskCount - a.taskCount || compareId(a.userId, b.userId))
      .map(({ total: _total, ...row }) => ({
        ...row,
        activeMember: row.activeMember === 1,
      })),
    total: loadTotal,
    offset: query.offset,
    limit: query.limit,
  });
}
export async function overviewIterationDelays(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  timezone: string,
  query: OverviewDelayQuery,
) {
  const { taskWhere } = scopeSql(tenantId, projectId, query);
  const now = new Date(),
    todayText = todayIn(timezone, now),
    today = calendarDate(todayText),
    start = new Date(today);
  if (query.period === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (query.period === 'month') start.setUTCDate(1);
  if (query.period === 'last30') start.setUTCDate(start.getUTCDate() - 29);
  const dateRange =
    query.period === 'all'
      ? null
      : {
          startDate:
            query.period === 'custom'
              ? (query.startDate ?? todayText)
              : start.toISOString().slice(0, 10),
          endDate: query.period === 'custom' ? (query.endDate ?? todayText) : todayText,
        };

  const dueCondition = Prisma.sql`t.due_date<${today} ${dateRange ? Prisma.sql`AND t.due_date>=${calendarDate(dateRange.startDate)} AND t.due_date<=${calendarDate(dateRange.endDate)}` : Prisma.empty}`;
  const iterationRows = z
    .array(
      z.object({
        id: z.string().nullable(),
        name: z.string(),
        status: z.string(),
        taskCount: n,
        done: n,
        due: n,
        late: n,
        unknown: n,
        total: n,
      }),
    )
    .parse(
      await tx.$queryRaw`
    WITH candidates AS (
      SELECT i.id,i.name,i.status FROM iterations i WHERE i.tenant_id=${tenantId} AND i.project_id=${projectId}
        ${query.iteration === 'unplanned' ? Prisma.sql`AND FALSE` : query.iteration ? Prisma.sql`AND i.id=${query.iteration}` : Prisma.empty}
      UNION ALL SELECT NULL,'未排入迭代','unplanned' WHERE EXISTS(SELECT 1 FROM tasks t FORCE INDEX (idx_tasks_project_iteration) ${taskWhere} AND t.iteration_id IS NULL)
    ), selected AS (
      SELECT * FROM candidates ORDER BY CASE status WHEN 'pending_release' THEN 0 WHEN 'in_testing' THEN 1 WHEN 'in_development' THEN 2 WHEN 'not_started' THEN 3 WHEN 'published' THEN 4 ELSE 5 END,id LIMIT ${query.limit} OFFSET ${query.offset}
    ), selected_tasks AS (
      SELECT t.id,t.iteration_id,t.status,t.due_date FROM selected i STRAIGHT_JOIN tasks t FORCE INDEX (idx_tasks_project_iteration) ON t.iteration_id<=>i.id ${taskWhere}
    ), latest_done AS (
      SELECT /*+ NO_MERGE(t) */ h.task_id,MAX(h.task_version) AS version FROM selected_tasks t STRAIGHT_JOIN task_status_history h FORCE INDEX (uk_tsh_task_version) ON h.task_id=t.id AND h.to_status='done'
      WHERE h.tenant_id=${tenantId} AND h.project_id=${projectId} AND t.status='done' AND ${dueCondition} GROUP BY h.task_id
    ), facts AS (
      SELECT /*+ NO_MERGE(t) */ t.iteration_id,COUNT(*) AS taskCount,SUM(t.status='done') AS done,SUM(CASE WHEN ${dueCondition} THEN 1 ELSE 0 END) AS due,
      SUM(CASE WHEN ${dueCondition} AND (t.status<>'done' OR DATE(JSON_UNQUOTE(JSON_EXTRACT(h.metadata,'$.effectiveDate')))>t.due_date) THEN 1 ELSE 0 END) AS late,
      SUM(CASE WHEN ${dueCondition} AND t.status='done' AND DATE(JSON_UNQUOTE(JSON_EXTRACT(h.metadata,'$.effectiveDate'))) IS NULL THEN 1 ELSE 0 END) AS unknown
      FROM selected_tasks t LEFT JOIN latest_done d ON d.task_id=t.id LEFT JOIN task_status_history h ON h.task_id=d.task_id AND h.task_version=d.version AND h.tenant_id=${tenantId} AND h.project_id=${projectId} GROUP BY t.iteration_id
    )
    SELECT /*+ MAX_EXECUTION_TIME(2000) */ i.id,COALESCE(i.name,'') AS name,COALESCE(i.status,'') AS status,COALESCE(f.taskCount,0) AS taskCount,COALESCE(f.done,0) AS done,COALESCE(f.due,0) AS due,COALESCE(f.late,0) AS late,COALESCE(f.unknown,0) AS unknown,totals.total
      FROM (SELECT COUNT(*) AS total FROM candidates) totals LEFT JOIN selected i ON TRUE
      LEFT JOIN facts f ON f.iteration_id<=>i.id`,
    );
  const iterationsTotal = Math.max(0, ...iterationRows.map((row) => row.total));

  return overviewDelaysSchema.parse({
    ...{
      items: iterationRows
        .filter((row) => row.name !== '')
        .sort(
          (a, b) =>
            [
              'pending_release',
              'in_testing',
              'in_development',
              'not_started',
              'published',
              'unplanned',
            ].indexOf(a.status) -
              [
                'pending_release',
                'in_testing',
                'in_development',
                'not_started',
                'published',
                'unplanned',
              ].indexOf(b.status) || compareId(a.id, b.id),
        )
        .map(({ total: _total, ...row }) => ({
          ...row,
          delayRate:
            row.due && row.unknown === 0
              ? new Prisma.Decimal(row.late).div(row.due).toFixed(4)
              : null,
        })),
      total: iterationsTotal,
      offset: query.offset,
      limit: query.limit,
    },
    dateRange,
  });
}
export async function overviewTaskAlerts(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  query: OverviewPageQuery,
  kind: 'blocked' | 'overdue',
  timezone?: string,
) {
  const { taskWhere } = scopeSql(tenantId, projectId, query);
  const today = kind === 'overdue' && timezone ? calendarDate(todayIn(timezone)) : null;
  const offset = query.offset;
  const condition =
    kind === 'blocked'
      ? Prisma.sql`t.status='blocked'`
      : Prisma.sql`t.status IN (${Prisma.join(taskExecutionStatusValues)}) AND t.due_date<${today}`;
  const result = z.array(z.object({ payload: z.unknown(), total: n })).parse(
    await tx.$queryRaw`
      WITH matches AS (SELECT t.id,t.due_date FROM tasks t FORCE INDEX (idx_tasks_project_risk) ${taskWhere} AND ${condition}), selected AS (
        SELECT * FROM matches ORDER BY ${kind === 'blocked' ? Prisma.sql`due_date IS NULL,` : Prisma.empty} due_date,id LIMIT ${query.limit} OFFSET ${offset}
      ) SELECT /*+ MAX_EXECUTION_TIME(2000) */ IF(s.id IS NULL,NULL,JSON_OBJECT('id',s.id,'code',s.code,'title',s.title,'status',s.status,'priority',s.priority,
        'assignee',IF(u.id IS NULL,NULL,JSON_OBJECT('id',u.id,'displayName',u.display_name)),
        'iteration',IF(i.id IS NULL,NULL,JSON_OBJECT('id',i.id,'name',i.name)),
        'dueDate',DATE_FORMAT(s.due_date,'%Y-%m-%d'),'blockedReason',s.blocked_reason)) AS payload,totals.total
        FROM (SELECT COUNT(*) AS total FROM matches) totals LEFT JOIN selected p ON TRUE LEFT JOIN tasks s FORCE INDEX (PRIMARY) ON s.id=p.id AND s.tenant_id=${tenantId} AND s.project_id=${projectId} LEFT JOIN users u ON u.id=s.assignee_id LEFT JOIN iterations i ON i.id=s.iteration_id AND i.tenant_id=${tenantId} AND i.project_id=${projectId}`,
  );
  const response = overviewTasksSchema.parse({
    items: result
      .filter((row) => row.payload !== null)
      .map((row) =>
        typeof row.payload === 'string' ? (JSON.parse(row.payload) as unknown) : row.payload,
      ),
    total: Math.max(0, ...result.map((row) => row.total)),
    offset,
    limit: query.limit,
  });
  response.items.sort((a, b) =>
    a.dueDate === b.dueDate
      ? compareId(a.id, b.id)
      : a.dueDate === null
        ? 1
        : b.dueDate === null
          ? -1
          : a.dueDate < b.dueDate
            ? -1
            : 1,
  );
  return response;
}
