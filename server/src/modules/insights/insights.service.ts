import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { fromZonedTime } from 'date-fns-tz';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { projectTimeFactsRowsSql, mapProjectTimeFacts } from '../timesheets/project-time-facts.js';
import type { ProjectTimeRange } from '../timesheets/project-time-facts.js';
import { taskHourTotalsSql } from '../timesheets/timesheet-queries.js';
import { riskItemSchema, riskTypes, riskTypeSchema } from './dto/insights.dto.js';
import type { RiskQuery, DashboardQuery } from './dto/insights.dto.js';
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
const settingsSchema = z.object({
  timezone: z.string(),
  riskOverloadTaskCount: z.number(),
  riskOverloadHours: amount,
  riskDueSoonDays: z.number(),
  riskCompletionThreshold: amount,
  riskOvertimeMultiplier: amount,
});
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
const rawRisk = z.object({
  type: riskTypeSchema,
  subjectId: z.string(),
  title: z.string(),
  subjectType: z.enum(['task', 'requirement', 'user', 'project']),
  assigneeId: z.string().nullable(),
  displayName: z.string().nullable(),
  dueDate: z.date().nullable(),
  blockedReason: z.string().nullable(),
  taskCount: n.nullable(),
  unestimatedTaskCount: n.nullable(),
  estimateHours: amount.nullable(),
  actualHours: amount.nullable(),
  deviationHours: amount.nullable(),
});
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
    const row = await tx.tenantSettings.findUnique({ where: { tenantId } });
    if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    return settingsSchema.parse(row);
  }
  private thresholds(s: Settings) {
    return {
      overloadTaskCount: s.riskOverloadTaskCount,
      overloadHours: s.riskOverloadHours.toFixed(2),
      dueSoonDays: s.riskDueSoonDays,
      completionThreshold: s.riskCompletionThreshold.toFixed(4),
      overtimeMultiplier: s.riskOvertimeMultiplier.toFixed(2),
    };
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
  private riskCandidatesSql(
    tid: string,
    pid: string,
    s: Settings,
    sources: { load?: Prisma.Sql; completion?: Prisma.Sql; hours?: Prisma.Sql } = {},
    filter: ScopeFilter = {},
  ): Prisma.Sql {
    const today = calendarDate(todayIn(s.timezone)),
      end = new Date(today);
    end.setUTCDate(end.getUTCDate() + s.riskDueSoonDays);
    // These covering paths are pinned after comparing real MySQL execution plans.
    const scope = Prisma.sql`t.tenant_id=${tid} AND t.project_id=${pid} ${taskScope(filter)}`;
    const overtime = Prisma.sql`SELECT 'overtime',t.id,NULL,NULL,t.estimate_hours,h.actual,h.actual-t.estimate_hours FROM (${sources.hours ?? taskHourTotalsSql(tid, pid)}) h INNER JOIN tasks t FORCE INDEX (PRIMARY) ON t.id=h.task_id WHERE ${scope} AND t.status IN (${taskExecutionSql}) AND t.estimate_hours>0 AND h.actual>t.estimate_hours*${s.riskOvertimeMultiplier}`;
    const load =
      sources.load ??
      Prisma.sql`
      SELECT userId,SUM(taskCount) AS taskCount,SUM(unestimatedTaskCount) AS unestimatedTaskCount,SUM(estimateHours) AS estimateHours FROM (
        SELECT t.status,t.assignee_id AS userId,COUNT(*) AS taskCount,
          SUM(t.estimate_hours IS NULL OR t.estimate_hours<=0) AS unestimatedTaskCount,SUM(COALESCE(t.estimate_hours,0)) AS estimateHours
        FROM tasks t FORCE INDEX (idx_tasks_project_risk) WHERE ${scope} AND t.assignee_id IS NOT NULL AND t.status IN (${taskExecutionSql})
        GROUP BY t.status,t.assignee_id
      ) grouped_load GROUP BY userId`;
    const overload = Prisma.sql`SELECT 'overload',l.userId,l.taskCount,l.unestimatedTaskCount,l.estimateHours,NULL,NULL FROM (${load}) l WHERE l.userId IS NOT NULL AND (l.taskCount>${s.riskOverloadTaskCount} OR l.estimateHours>${s.riskOverloadHours})`;
    const completion =
      sources.completion ??
      Prisma.sql`SELECT SUM(t.status='done')/NULLIF(SUM(t.status<>'cancelled'),0) FROM tasks t FORCE INDEX (idx_tasks_project_risk) WHERE ${scope}`;
    // Scalar LIMIT 1 keeps the requirement lookup correlated; MySQL otherwise
    // materialized all effective tasks for NOT EXISTS in the measured plan.
    return Prisma.sql`
      SELECT 'overdue' AS type,t.id AS subjectId,NULL AS taskCount,NULL AS unestimatedTaskCount,NULL AS estimateHours,NULL AS actualHours,NULL AS deviationHours FROM tasks t FORCE INDEX (idx_tasks_project_risk) WHERE ${scope} AND t.status IN (${taskExecutionSql}) AND t.due_date<${today}
      UNION ALL SELECT 'blocked',t.id,NULL,NULL,NULL,NULL,NULL FROM tasks t FORCE INDEX (idx_tasks_project_risk) WHERE ${scope} AND t.status='blocked'
      UNION ALL ${overload}
      UNION ALL SELECT 'requirement_without_tasks',r.id,NULL,NULL,NULL,NULL,NULL FROM requirements r WHERE r.tenant_id=${tid} AND r.project_id=${pid} ${requirementScope(filter)} AND r.status='confirmed' AND (SELECT t.id FROM tasks t FORCE INDEX (idx_tasks_requirement) WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.requirement_id=r.id AND t.status<>'cancelled' LIMIT 1) IS NULL
      UNION ALL SELECT 'project_due',p.id,NULL,NULL,NULL,NULL,NULL FROM projects p WHERE p.tenant_id=${tid} AND p.id=${pid} ${filter.iteration || filter.assignee ? Prisma.sql`AND FALSE` : Prisma.empty} AND p.end_date>=${today} AND p.end_date<=${end} AND COALESCE((${completion}),0)<${s.riskCompletionThreshold}
      UNION ALL ${overtime}`;
  }
  private riskDetailsSql(tid: string, pid: string, candidates: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`SELECT c.type,c.subjectId,COALESCE(t.title,r.title,subject_user.display_name,p.name) AS title,
      CASE WHEN c.type='overload' THEN 'user' WHEN c.type='project_due' THEN 'project' WHEN c.type='requirement_without_tasks' THEN 'requirement' ELSE 'task' END AS subjectType,
      COALESCE(t.assignee_id,r.assignee_id,CASE WHEN c.type='overload' THEN c.subjectId ELSE NULL END) AS assigneeId,assignee.display_name AS displayName,
      COALESCE(t.due_date,p.end_date) AS dueDate,CASE WHEN c.type='blocked' THEN LEFT(t.blocked_reason,500) ELSE NULL END AS blockedReason,
      c.taskCount,c.unestimatedTaskCount,COALESCE(c.estimateHours,t.estimate_hours) AS estimateHours,c.actualHours,c.deviationHours
      FROM (${candidates}) c
      LEFT JOIN tasks t ON c.type IN ('overdue','blocked','overtime') AND t.id=c.subjectId AND t.tenant_id=${tid} AND t.project_id=${pid}
      LEFT JOIN requirements r ON c.type='requirement_without_tasks' AND r.id=c.subjectId AND r.tenant_id=${tid} AND r.project_id=${pid}
      LEFT JOIN projects p ON c.type='project_due' AND p.id=c.subjectId AND p.tenant_id=${tid}
      LEFT JOIN users subject_user ON c.type='overload' AND subject_user.id=c.subjectId
      LEFT JOIN users assignee ON assignee.id=COALESCE(t.assignee_id,r.assignee_id,CASE WHEN c.type='overload' THEN c.subjectId ELSE NULL END)`;
  }
  private riskSql(tid: string, pid: string, s: Settings): Prisma.Sql {
    return this.riskDetailsSql(tid, pid, this.riskCandidatesSql(tid, pid, s));
  }
  private async risksIn(
    tx: Prisma.TransactionClient,
    tid: string,
    pid: string,
    s: Settings,
    query: RiskQuery,
    archived: boolean,
  ) {
    const counts = Object.fromEntries(riskTypes.map((type) => [type, 0]));
    if (archived)
      return { items: [], total: 0, counts, pageInfo: { hasMore: false, nextCursor: null } };
    const source = this.riskCandidatesSql(tid, pid, s, {}, query),
      where = query.type ? Prisma.sql`type=${query.type}` : Prisma.sql`1=1`;
    const binding = requestHash({
      tenantId: tid,
      projectId: pid,
      type: query.type ?? null,
      iteration: query.iteration ?? null,
      assignee: query.assignee ?? null,
    });
    let cursor: { type: string; id: string } | null = null;
    if (query.cursor) {
      try {
        const data = z
          .object({ type: riskTypeSchema, id: z.uuid(), binding: z.string() })
          .parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString()) as unknown);
        if (data.binding !== binding) throw new Error('Scope mismatch');
        cursor = data;
      } catch {
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Invalid risk cursor.');
      }
    }
    const countRow = z.object({ rowKind: z.literal('count'), type: riskTypeSchema, n });
    const itemRow = rawRisk.extend({ rowKind: z.literal('item') });
    const result = z.array(z.discriminatedUnion('rowKind', [countRow, itemRow])).parse(
      await tx.$queryRaw`
      WITH risk_candidates AS (${source}), selected AS (SELECT * FROM risk_candidates WHERE ${where} ${cursor ? Prisma.sql`AND (type>${cursor.type} OR (type=${cursor.type} AND subjectId>${cursor.id}))` : Prisma.empty} ORDER BY type,subjectId LIMIT ${query.limit + 1})
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ 'count' AS rowKind,type,COUNT(*) AS n,
        NULL AS subjectId,NULL AS title,NULL AS subjectType,NULL AS assigneeId,NULL AS displayName,NULL AS dueDate,NULL AS blockedReason,NULL AS taskCount,NULL AS unestimatedTaskCount,NULL AS estimateHours,NULL AS actualHours,NULL AS deviationHours
      FROM risk_candidates GROUP BY type
      UNION ALL
      SELECT 'item',type,NULL,subjectId,title,subjectType,assigneeId,displayName,dueDate,blockedReason,taskCount,unestimatedTaskCount,estimateHours,actualHours,deviationHours
      FROM (${this.riskDetailsSql(tid, pid, Prisma.sql`SELECT * FROM selected`)}) page`,
    );
    for (const row of result) if (row.rowKind === 'count') counts[row.type] = row.n;
    const rows = result
      .filter((row): row is z.infer<typeof itemRow> => row.rowKind === 'item')
      .sort((a, b) => a.type.localeCompare(b.type) || a.subjectId.localeCompare(b.subjectId));
    const visible = rows.slice(0, query.limit),
      hasMore = rows.length > query.limit,
      last = visible.at(-1);
    return {
      items: visible.map((row) =>
        riskItemSchema.parse({
          type: row.type,
          subject: { id: row.subjectId, title: row.title, type: row.subjectType },
          assignee: row.assigneeId
            ? { id: row.assigneeId, displayName: row.displayName ?? '' }
            : null,
          dueDate: row.dueDate ? day(row.dueDate) : null,
          blockedReason: row.blockedReason,
          taskCount: row.taskCount,
          unestimatedTaskCount: row.unestimatedTaskCount,
          estimateHours: row.estimateHours?.toFixed(2) ?? null,
          actualHours: row.actualHours?.toFixed(2) ?? null,
          deviationHours: row.deviationHours?.toFixed(2) ?? null,
        }),
      ),
      total: query.type
        ? (counts[query.type] ?? 0)
        : Object.values(counts).reduce((a, b) => a + b, 0),
      counts,
      pageInfo: {
        hasMore,
        nextCursor:
          hasMore && last
            ? Buffer.from(
                JSON.stringify({ binding, type: last.type, id: last.subjectId }),
              ).toString('base64url')
            : null,
      },
    };
  }
  async risks(actor: Actor, tid: string, pid: string, query: RiskQuery) {
    await this.access.project(actor, tid, pid);
    return runHeavyQuery(tid, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tid, pid, { tx });
        const s = await this.settings(tx, tid);
        const { filter } = await this.resolveScope(tx, tid, pid, actor, query);
        return {
          projectId: pid,
          dataAsOf: new Date().toISOString(),
          timezone: s.timezone,
          thresholds: this.thresholds(s),
          ...(await this.risksIn(
            tx,
            tid,
            pid,
            s,
            { ...query, ...filter },
            scope.project.status === 'archived',
          )),
        };
      }),
    );
  }
  // Caller holds the current project scope and shared heavy-query admission.
  async riskBySubjectInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    type: z.infer<typeof riskTypeSchema>,
    subjectId: string,
  ) {
    const project = await tx.projects.findFirst({
      where: { id: projectId, tenantId },
      select: { status: true, endDate: true },
    });
    if (!project) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const settings = await this.settings(tx, tenantId);
    const rows =
      project.status === 'archived'
        ? []
        : z
            .array(rawRisk)
            .parse(
              await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (${this.riskSql(tenantId, projectId, settings)}) r WHERE type=${type} AND subjectId=${subjectId} LIMIT 1`,
            );
    const row = rows[0];
    return {
      dataAsOf: new Date().toISOString(),
      timezone: settings.timezone,
      thresholds: this.thresholds(settings),
      projectDeadline: project.endDate?.toISOString().slice(0, 10) ?? null,
      item: row
        ? riskItemSchema.parse({
            type: row.type,
            subject: { id: row.subjectId, title: row.title, type: row.subjectType },
            assignee: row.assigneeId
              ? { id: row.assigneeId, displayName: row.displayName ?? '' }
              : null,
            dueDate: row.dueDate ? day(row.dueDate) : null,
            blockedReason: row.blockedReason,
            taskCount: row.taskCount,
            unestimatedTaskCount: row.unestimatedTaskCount,
            estimateHours: row.estimateHours?.toFixed(2) ?? null,
            actualHours: row.actualHours?.toFixed(2) ?? null,
            deviationHours: row.deviationHours?.toFixed(2) ?? null,
          })
        : null,
    };
  }
  // Caller owns Access scope and the shared heavy-query slot in this transaction.
  async riskSnapshotInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    limit = 1000,
  ) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const project = await tx.projects.findFirst({
      where: { id: projectId, tenantId },
      select: { status: true },
    });
    if (!project) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const settings = await this.settings(tx, tenantId);
    return {
      dataAsOf: new Date().toISOString(),
      thresholds: this.thresholds(settings),
      ...(await this.risksIn(
        tx,
        tenantId,
        projectId,
        settings,
        { limit },
        project.status === 'archived',
      )),
    };
  }
  private async dashboardTimeAndRisks(
    tx: Prisma.TransactionClient,
    tid: string,
    pid: string,
    settings: Settings,
    range: ProjectTimeRange,
    archived: boolean,
    query: DashboardQuery,
  ) {
    const counts = Object.fromEntries(riskTypes.map((type) => [type, 0]));
    // Aggregate narrow covering indexes; fetch titles and names only for the visible page.
    const candidates = archived
      ? Prisma.sql`SELECT 'blocked' AS type,'' AS subjectId,NULL AS taskCount,NULL AS unestimatedTaskCount,NULL AS estimateHours,NULL AS actualHours,NULL AS deviationHours WHERE FALSE`
      : this.riskCandidatesSql(
          tid,
          pid,
          settings,
          {
            load: Prisma.sql`SELECT * FROM load_facts`,
            completion: Prisma.sql`SELECT SUM(CASE WHEN status='done' THEN taskCount ELSE 0 END)/NULLIF(SUM(CASE WHEN status<>'cancelled' THEN taskCount ELSE 0 END),0) FROM task_summary`,
            hours: Prisma.sql`SELECT task_id,actual FROM project_hours WHERE task_id IS NOT NULL`,
          },
          query,
        );
    const rows = z
      .array(
        z.object({
          kind: z.enum(['time', 'time-day', 'risk-count', 'risk', 'status', 'load', 'load-count']),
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
      ),selected_load AS (SELECT * FROM load_facts ORDER BY userId LIMIT ${query.loadLimit} OFFSET ${query.loadOffset}),
      risk_candidates AS (${candidates}),selected AS (SELECT * FROM risk_candidates ORDER BY type,subjectId LIMIT 5)
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ 'time' AS kind,JSON_OBJECT('bucket',bucket,'taskCount',taskCount,'estimate',CAST(estimate AS CHAR),'actual',CAST(actual AS CHAR),'deviation',CAST(deviation AS CHAR),'intervalHours',CAST(intervalHours AS CHAR),'intervalGroups',intervalGroups) AS payload FROM time_facts
      UNION ALL SELECT 'status',JSON_OBJECT('status',status,'count',SUM(taskCount)) FROM task_summary GROUP BY status
      UNION ALL SELECT 'time-day',JSON_OBJECT('date',DATE_FORMAT(work_date,'%Y-%m-%d'),'hours',CAST(SUM(hours) AS CHAR)) FROM scoped_entries WHERE work_date>=${calendarDate(range.startDate)} AND work_date<=${calendarDate(range.endDate)} GROUP BY work_date
      UNION ALL SELECT 'load-count',JSON_OBJECT('n',COUNT(*)) FROM load_facts
      UNION ALL SELECT 'load',JSON_OBJECT('userId',l.userId,'displayName',u.display_name,'taskCount',l.taskCount,'unestimatedTaskCount',l.unestimatedTaskCount,'estimateHours',CAST(l.estimateHours AS CHAR)) FROM selected_load l LEFT JOIN users u ON u.id=l.userId
      UNION ALL SELECT 'risk-count',JSON_OBJECT('type',type,'n',COUNT(*)) FROM risk_candidates GROUP BY type
      UNION ALL SELECT 'risk',JSON_OBJECT('type',type,'subjectId',subjectId,'title',title,'subjectType',subjectType,'assigneeId',assigneeId,'displayName',displayName,'dueDate',DATE_FORMAT(dueDate,'%Y-%m-%d'),'blockedReason',blockedReason,'taskCount',taskCount,'unestimatedTaskCount',unestimatedTaskCount,'estimateHours',CAST(estimateHours AS CHAR),'actualHours',CAST(actualHours AS CHAR),'deviationHours',CAST(deviationHours AS CHAR)) FROM (${this.riskDetailsSql(tid, pid, Prisma.sql`SELECT * FROM selected`)}) page`,
      );
    const payload = (value: unknown): unknown =>
      typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
    for (const row of rows.filter((row) => row.kind === 'risk-count')) {
      const parsed = z.object({ type: riskTypeSchema, n }).parse(payload(row.payload));
      counts[parsed.type] = parsed.n;
    }
    const riskRows = rows
      .filter((row) => row.kind === 'risk')
      .map((row) => {
        const parsed = rawRisk
          .omit({ dueDate: true })
          .extend({ dueDate: z.string().nullable() })
          .parse(payload(row.payload));
        return { ...parsed, dueDate: parsed.dueDate ? calendarDate(parsed.dueDate) : null };
      })
      .sort((a, b) => a.type.localeCompare(b.type) || a.subjectId.localeCompare(b.subjectId));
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
      risk: {
        counts,
        total: Object.values(counts).reduce((a, b) => a + b, 0),
        items: riskRows.map((row) =>
          riskItemSchema.parse({
            type: row.type,
            subject: { id: row.subjectId, title: row.title, type: row.subjectType },
            assignee: row.assigneeId
              ? { id: row.assigneeId, displayName: row.displayName ?? '' }
              : null,
            dueDate: row.dueDate ? day(row.dueDate) : null,
            blockedReason: row.blockedReason,
            taskCount: row.taskCount,
            unestimatedTaskCount: row.unestimatedTaskCount,
            estimateHours: row.estimateHours?.toFixed(2) ?? null,
            actualHours: row.actualHours?.toFixed(2) ?? null,
            deviationHours: row.deviationHours?.toFixed(2) ?? null,
          }),
        ),
      },
    };
  }
  async dashboard(actor: Actor, tid: string, pid: string, query: DashboardQuery) {
    return runHeavyQuery(tid, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tid, pid, { tx }),
          s = await this.settings(tx, tid),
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
        const { timeFacts, timeTrend, risk, statusRows, loadRows, totalLoad } =
          await this.dashboardTimeAndRisks(
            tx,
            tid,
            pid,
            s,
            range,
            scope.project.status === 'archived',
            { ...query, ...filter },
          );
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
          risks: { total: risk.total, counts: risk.counts, preview: risk.items },
        };
      }),
    );
  }
}
