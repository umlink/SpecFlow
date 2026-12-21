import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { fromZonedTime } from 'date-fns-tz';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { projectTimeFactsRowsSql, mapProjectTimeFacts } from '../timesheets/project-time-facts.js';
import type { ProjectTimeRange } from '../timesheets/project-time-facts.js';
import type { DashboardQuery } from './dto/insights.dto.js';
import type {
  OverviewQuery,
  OverviewPageQuery,
  OverviewDelayQuery,
  OverviewSelection,
} from './dto/project-overview.dto.js';
import {
  overviewSummary,
  overviewWorkload,
  overviewIterationDelays,
  overviewTaskAlerts,
} from './project-overview.js';
import { taskExecutionStatusValues, taskStatusValues } from '../work-items/work-item-status.js';
const n = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const amount = z.unknown().transform((value) => new Prisma.Decimal(String(value)));
const taskExecutionSql = Prisma.join(taskExecutionStatusValues);
const settingsSchema = z.object({ timezone: z.string() });
type Settings = z.infer<typeof settingsSchema>;
type ScopeFilter = Pick<DashboardQuery, 'iteration' | 'assignee'>;
function taskScope(filter: ScopeFilter): Prisma.Sql {
  return Prisma.sql`${filter.iteration === 'unplanned' ? Prisma.sql`AND t.iteration_id IS NULL` : filter.iteration ? Prisma.sql`AND t.iteration_id=${filter.iteration}` : Prisma.empty}
    ${filter.assignee === 'unassigned' ? Prisma.sql`AND t.assignee_id IS NULL` : filter.assignee ? Prisma.sql`AND t.assignee_id=${filter.assignee}` : Prisma.empty}`;
}
function requirementScope(filter: ScopeFilter): Prisma.Sql {
  return Prisma.sql`${filter.iteration === 'unplanned' ? Prisma.sql`AND r.iteration_id IS NULL` : filter.iteration ? Prisma.sql`AND r.iteration_id=${filter.iteration}` : Prisma.empty}
    ${filter.assignee === 'unassigned' ? Prisma.sql`AND r.assignee_id IS NULL` : filter.assignee ? Prisma.sql`AND r.assignee_id=${filter.assignee}` : Prisma.empty}`;
}
const day = (date: Date) => date.toISOString().slice(0, 10);
@Injectable()
export class InsightsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  async overview(actor: Actor, tid: string, pid: string, query: OverviewQuery) {
    return this.overviewRead(actor, tid, pid, query, async (tx, resolved, scope) => {
      const settings = await this.settings(tx, tid);
      return overviewSummary(tx, tid, pid, settings.timezone, resolved, scope);
    });
  }
  async overviewWorkload(actor: Actor, tid: string, pid: string, query: OverviewPageQuery) {
    return this.overviewRead(actor, tid, pid, query, async (tx, resolved) => {
      const settings = await this.settings(tx, tid);
      return overviewWorkload(tx, tid, pid, settings.timezone, resolved);
    });
  }
  async overviewDelays(actor: Actor, tid: string, pid: string, query: OverviewDelayQuery) {
    return this.overviewRead(actor, tid, pid, query, async (tx, resolved) => {
      const settings = await this.settings(tx, tid);
      if (resolved.endDate && resolved.endDate > todayIn(settings.timezone))
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          '时间范围不能包含未来日期。',
        );
      return overviewIterationDelays(tx, tid, pid, settings.timezone, resolved);
    });
  }
  async overviewTasks(
    actor: Actor,
    tid: string,
    pid: string,
    query: OverviewPageQuery,
    kind: 'blocked' | 'overdue',
  ) {
    return this.overviewRead(
      actor,
      tid,
      pid,
      query,
      async (tx, resolved) => {
        const timezone = kind === 'overdue' ? (await this.settings(tx, tid)).timezone : undefined;
        return overviewTaskAlerts(tx, tid, pid, resolved, kind, timezone);
      },
      false,
    );
  }
  private async overviewRead<Q extends OverviewQuery, T>(
    actor: Actor,
    tid: string,
    pid: string,
    query: Q,
    read: (tx: Prisma.TransactionClient, query: Q, scope: OverviewSelection) => Promise<T>,
    heavy = true,
  ) {
    const action = () =>
      this.db.$transaction(
        async (tx) => {
          await this.access.project(actor, tid, pid, { tx });
          const { filter, scope } = await this.resolveScope(tx, tid, pid, actor, query);
          return read(tx, { ...query, ...filter }, scope);
        },
        { timeout: 15000, isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    // Summary, workload and completion history share the existing heavy-query budget.
    // Bounded task lists keep their SQL timeout and authorization without occupying those slots.
    return heavy ? runHeavyQuery(tid, action) : action();
  }
  private async settings(tx: Prisma.TransactionClient, tenantId: string): Promise<Settings> {
    const row = await tx.tenantSettings.findUnique({
      where: { tenantId },
      select: { timezone: true },
    });
    if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    return settingsSchema.parse(row);
  }
  private async resolveScope(
    tx: Prisma.TransactionClient,
    tid: string,
    pid: string,
    actor: Actor,
    query: ScopeFilter,
  ) {
    const filter = {
      iteration: query.iteration,
      assignee: query.assignee === 'me' ? actor.userId : query.assignee,
    };
    const iteration =
      filter.iteration && filter.iteration !== 'unplanned'
        ? await tx.iterations.findFirst({
            where: { tenantId: tid, projectId: pid, id: filter.iteration },
            select: { id: true, name: true },
          })
        : null;
    if (filter.iteration && filter.iteration !== 'unplanned' && !iteration)
      throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const member =
      filter.assignee && filter.assignee !== 'unassigned'
        ? await tx.projectMembers.findFirst({
            where: { tenantId: tid, projectId: pid, userId: filter.assignee },
            select: { userIdRelation: { select: { id: true, displayName: true } } },
          })
        : null;
    if (filter.assignee && filter.assignee !== 'unassigned' && !member)
      throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return {
      filter,
      scope: {
        iteration,
        unplanned: filter.iteration === 'unplanned',
        assignee: member?.userIdRelation ?? null,
        unassigned: filter.assignee === 'unassigned',
      },
    };
  }
  private async dashboardTimeFacts(
    tx: Prisma.TransactionClient,
    tid: string,
    pid: string,
    range: ProjectTimeRange,
    query: DashboardQuery,
  ) {
    const rows = z
      .array(
        z.object({
          kind: z.enum(['time', 'time-day', 'status', 'load', 'load-count']),
          payload: z.unknown(),
        }),
      )
      .parse(
        await tx.$queryRaw`
      WITH scoped_entries AS (
        SELECT e.task_id,e.hours,e.work_date
        FROM time_entries e LEFT JOIN tasks t ON t.id=e.task_id AND t.tenant_id=${tid} AND t.project_id=${pid}
        WHERE e.tenant_id=${tid} AND e.project_id=${pid}
          AND ((e.task_id IS NOT NULL AND t.id IS NOT NULL ${taskScope(query)}) OR (e.task_id IS NULL ${query.iteration ? Prisma.sql`AND FALSE` : Prisma.empty} ${query.assignee === 'unassigned' ? Prisma.sql`AND FALSE` : query.assignee ? Prisma.sql`AND e.user_id=${query.assignee}` : Prisma.empty}))
      ),project_hours AS (
        SELECT task_id,SUM(hours) AS actual,
          SUM(CASE WHEN work_date>=${calendarDate(range.startDate)} AND work_date<=${calendarDate(range.endDate)} THEN hours ELSE 0 END) AS intervalHours,
          SUM(CASE WHEN work_date>=${calendarDate(range.startDate)} AND work_date<=${calendarDate(range.endDate)} THEN 1 ELSE 0 END) AS intervalRecords
        FROM scoped_entries GROUP BY task_id
      ),
      task_summary AS (
        SELECT t.status,t.assignee_id AS userId,
          COUNT(*) AS taskCount,SUM(CASE WHEN t.estimate_hours>0 THEN 1 ELSE 0 END) AS estimatedTaskCount,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN t.estimate_hours ELSE 0 END),0) AS estimateHours
        FROM tasks t WHERE t.tenant_id=${tid} AND t.project_id=${pid} ${taskScope(query)}
        GROUP BY t.status,t.assignee_id
      ),time_facts AS (${projectTimeFactsRowsSql(
        tid,
        pid,
        range,
        false,
        Prisma.sql`
        SELECT 'active' AS bucket,SUM(estimatedTaskCount) AS taskCount,SUM(estimateHours) AS estimate,0 AS actual,
          -SUM(estimateHours) AS deviation,0 AS intervalHours,0 AS intervalGroups FROM task_summary WHERE status<>'cancelled' HAVING SUM(estimatedTaskCount)>0
        UNION ALL SELECT 'unestimated',SUM(taskCount-estimatedTaskCount),0,0,0,0,0 FROM task_summary WHERE status<>'cancelled' HAVING SUM(taskCount-estimatedTaskCount)>0
        UNION ALL SELECT 'cancelled',SUM(taskCount),SUM(estimateHours),0,-SUM(estimateHours),0,0 FROM task_summary WHERE status='cancelled' HAVING SUM(taskCount)>0
      `,
      )}),load_facts AS (
        SELECT userId,SUM(taskCount) AS taskCount,SUM(taskCount-estimatedTaskCount) AS unestimatedTaskCount,SUM(estimateHours) AS estimateHours
        FROM task_summary WHERE status IN (${taskExecutionSql}) GROUP BY userId
      ),selected_load AS (SELECT * FROM load_facts ORDER BY userId LIMIT ${query.loadLimit} OFFSET ${query.loadOffset})
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ 'time' AS kind,JSON_OBJECT('bucket',bucket,'taskCount',taskCount,'estimate',CAST(estimate AS CHAR),'actual',CAST(actual AS CHAR),'deviation',CAST(deviation AS CHAR),'intervalHours',CAST(intervalHours AS CHAR),'intervalGroups',intervalGroups) AS payload FROM time_facts
      UNION ALL SELECT 'status',JSON_OBJECT('status',status,'count',SUM(taskCount)) FROM task_summary GROUP BY status
      UNION ALL SELECT 'time-day',JSON_OBJECT('date',DATE_FORMAT(work_date,'%Y-%m-%d'),'hours',CAST(SUM(hours) AS CHAR)) FROM scoped_entries WHERE work_date>=${calendarDate(range.startDate)} AND work_date<=${calendarDate(range.endDate)} GROUP BY work_date
      UNION ALL SELECT 'load-count',JSON_OBJECT('n',COUNT(*)) FROM load_facts
      UNION ALL SELECT 'load',JSON_OBJECT('userId',l.userId,'displayName',u.display_name,'taskCount',l.taskCount,'unestimatedTaskCount',l.unestimatedTaskCount,'estimateHours',CAST(l.estimateHours AS CHAR)) FROM selected_load l LEFT JOIN users u ON u.id=l.userId`,
      );
    const payload = (value: unknown): unknown =>
      typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
    return {
      timeTrend: rows
        .filter((row) => row.kind === 'time-day')
        .map((row) => {
          const parsed = z
            .object({ date: z.iso.date(), hours: amount })
            .parse(payload(row.payload));
          return { date: parsed.date, hours: parsed.hours.toFixed(2) };
        })
        .sort((a, b) => a.date.localeCompare(b.date)),
      statusRows: rows
        .filter((row) => row.kind === 'status')
        .map((row) => z.object({ status: z.string(), count: n }).parse(payload(row.payload))),
      loadRows: rows
        .filter((row) => row.kind === 'load')
        .map((row) =>
          z
            .object({
              userId: z.string().nullable(),
              displayName: z.string().nullable(),
              taskCount: n,
              unestimatedTaskCount: n,
              estimateHours: amount,
            })
            .parse(payload(row.payload)),
        )
        .sort((a, b) => (a.userId ?? '').localeCompare(b.userId ?? '')),
      totalLoad:
        rows
          .filter((row) => row.kind === 'load-count')
          .map((row) => z.object({ n }).parse(payload(row.payload)))[0]?.n ?? 0,
      timeFacts: mapProjectTimeFacts(
        rows.filter((row) => row.kind === 'time').map((row) => payload(row.payload)),
      ),
    };
  }
  async dashboard(actor: Actor, tid: string, pid: string, query: DashboardQuery) {
    return runHeavyQuery(tid, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tid, pid, { tx });
        const s = await this.settings(tx, tid),
          dataAsOf = new Date().toISOString();
        const todayText = todayIn(s.timezone),
          today = calendarDate(todayText),
          start = new Date(today);
        if (query.period === 'week')
          start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
        if (query.period === 'month') start.setUTCDate(1);
        if (query.period === 'last30') start.setUTCDate(start.getUTCDate() - 29);
        const range =
          query.period === 'custom' && query.startDate && query.endDate
            ? { startDate: query.startDate, endDate: query.endDate }
            : { startDate: day(start), endDate: todayText };
        if (range.endDate > todayText)
          throw new BusinessError(
            400,
            commonErrorCodes.FIELD_VALIDATION,
            '时间范围不能包含未来日期。',
          );
        const { filter, scope: selection } = await this.resolveScope(tx, tid, pid, actor, query);
        const { timeFacts, timeTrend, statusRows, loadRows, totalLoad } =
          await this.dashboardTimeFacts(tx, tid, pid, range, { ...query, ...filter });
        const statusDistribution = Object.fromEntries(
          taskStatusValues.map((status) => [status, 0]),
        );
        for (const row of statusRows) statusDistribution[row.status] = row.count;
        const done = statusDistribution.done ?? 0,
          cancelled = statusDistribution.cancelled ?? 0,
          effective = statusRows
            .filter((row) => row.status !== 'cancelled')
            .reduce((a, b) => a + b.count, 0);
        // Calendar dates are interpreted in the organisation timezone, including DST boundaries.
        const recentStart = fromZonedTime(range.startDate + 'T00:00:00', s.timezone);
        const afterEnd = calendarDate(range.endDate);
        afterEnd.setUTCDate(afterEnd.getUTCDate() + 1);
        const recentEnd = fromZonedTime(day(afterEnd) + 'T00:00:00', s.timezone);
        const recent = z
          .array(
            z.object({
              type: z.enum(['task', 'requirement']),
              id: z.string(),
              title: z.string(),
              status: z.string(),
              updatedAt: z.date(),
            }),
          )
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM ((SELECT 'task' AS type,t.id,t.title,t.status,t.updated_at AS updatedAt FROM tasks t WHERE t.tenant_id=${tid} AND t.project_id=${pid} ${taskScope(filter)} AND t.updated_at>=${recentStart} AND t.updated_at<${recentEnd} ORDER BY t.updated_at DESC,t.id DESC LIMIT 10) UNION ALL (SELECT 'requirement',r.id,r.title,r.status,r.updated_at FROM requirements r WHERE r.tenant_id=${tid} AND r.project_id=${pid} ${requirementScope(filter)} AND r.updated_at>=${recentStart} AND r.updated_at<${recentEnd} ORDER BY r.updated_at DESC,r.id DESC LIMIT 10)) r ORDER BY updatedAt DESC,id DESC LIMIT 10`,
          );
        return {
          projectId: pid,
          dataAsOf,
          timezone: s.timezone,
          scope: selection,
          timeTrend,
          statusDistribution,
          completion: {
            done,
            effective,
            cancelled,
            rate: effective ? new Prisma.Decimal(done).div(effective).toFixed(4) : '0.0000',
          },
          load: {
            basis: 'current_project_unfinished_tasks' as const,
            items: loadRows.map((row) => ({ ...row, estimateHours: row.estimateHours.toFixed(2) })),
            total: totalLoad,
            offset: query.loadOffset,
            limit: query.loadLimit,
          },
          time: {
            dateRange: range,
            totalHours: timeFacts.interval.totalHours,
            taskHours: timeFacts.interval.taskHours,
            nonTaskHours: timeFacts.interval.nonTaskHours,
            cancelledTaskHours: timeFacts.interval.cancelledTaskHours,
            cumulative: {
              label: '整个任务累计' as const,
              active: timeFacts.cumulative.active,
              cancelled: timeFacts.cumulative.cancelled,
              unestimated: timeFacts.cumulative.unestimated,
            },
          },
          recent: recent.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
        };
      }),
    );
  }
}
