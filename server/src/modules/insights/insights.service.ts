import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { taskHourTotalsSql } from '../timesheets/timesheet-queries.js';
import { riskItemSchema, riskTypes, riskTypeSchema } from './dto/insights.dto.js';
import type { RiskQuery, DashboardQuery } from './dto/insights.dto.js';
const n = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const amount = z.unknown().transform((value) => new Prisma.Decimal(String(value)));
const settingsSchema = z.object({
  timezone: z.string(),
  riskOverloadTaskCount: z.number(),
  riskOverloadHours: amount,
  riskDueSoonDays: z.number(),
  riskCompletionThreshold: amount,
  riskOvertimeMultiplier: amount,
});
type Settings = z.infer<typeof settingsSchema>;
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
const zero = () => new Prisma.Decimal(0);
const day = (date: Date) => date.toISOString().slice(0, 10);
@Injectable()
export class InsightsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  private async settings(tx: Prisma.TransactionClient, tenantId: string): Promise<Settings> {
    const row = await tx.tenantSettings.findUnique({ where: { tenantId } });
    if (!row) throw new BusinessError(503, 'DEPENDENCY_UNAVAILABLE');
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
  private riskSql(tid: string, pid: string, s: Settings): Prisma.Sql {
    const today = calendarDate(todayIn(s.timezone)),
      end = new Date(today);
    end.setUTCDate(end.getUTCDate() + s.riskDueSoonDays);
    // Every branch has an explicit tenant/project predicate; numbers remain DECIMAL.
    return Prisma.sql`
   SELECT 'overdue' AS type,t.id AS subjectId,t.title,'task' AS subjectType,t.assignee_id AS assigneeId,u.display_name AS displayName,t.due_date AS dueDate,NULL AS blockedReason,NULL AS taskCount,NULL AS unestimatedTaskCount,t.estimate_hours AS estimateHours,NULL AS actualHours,NULL AS deviationHours FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.status IN ('todo','in_progress','blocked') AND t.due_date<${today}
   UNION ALL SELECT 'blocked',t.id,t.title,'task',t.assignee_id,u.display_name,t.due_date,LEFT(t.blocked_reason,500),NULL,NULL,t.estimate_hours,NULL,NULL FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.status='blocked'
   UNION ALL SELECT 'overload',t.assignee_id,MAX(u.display_name),'user',t.assignee_id,MAX(u.display_name),NULL,NULL,COUNT(*),SUM(CASE WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 1 ELSE 0 END),SUM(COALESCE(t.estimate_hours,0)),NULL,NULL FROM tasks t INNER JOIN users u ON u.id=t.assignee_id WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.status IN ('todo','in_progress','blocked') GROUP BY t.assignee_id HAVING COUNT(*)>${s.riskOverloadTaskCount} OR SUM(COALESCE(t.estimate_hours,0))>${s.riskOverloadHours}
   UNION ALL SELECT 'requirement_without_tasks',r.id,r.title,'requirement',r.assignee_id,u.display_name,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM requirements r LEFT JOIN users u ON u.id=r.assignee_id WHERE r.tenant_id=${tid} AND r.project_id=${pid} AND r.status='confirmed' AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.requirement_id=r.id AND t.status<>'cancelled')
   UNION ALL SELECT 'project_due',p.id,p.name,'project',NULL,NULL,p.end_date,NULL,NULL,NULL,NULL,NULL,NULL FROM projects p WHERE p.tenant_id=${tid} AND p.id=${pid} AND p.end_date>=${today} AND p.end_date<=${end} AND COALESCE((SELECT SUM(t.status='done')/NULLIF(SUM(t.status<>'cancelled'),0) FROM tasks t WHERE t.tenant_id=${tid} AND t.project_id=${pid}),0)<${s.riskCompletionThreshold}
   UNION ALL SELECT 'overtime',t.id,t.title,'task',t.assignee_id,u.display_name,t.due_date,NULL,NULL,NULL,t.estimate_hours,h.actual,h.actual-t.estimate_hours FROM tasks t INNER JOIN (${taskHourTotalsSql(tid, pid)}) h ON h.task_id=t.id LEFT JOIN users u ON u.id=t.assignee_id WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.status IN ('todo','in_progress','blocked') AND t.estimate_hours>0 AND h.actual>t.estimate_hours*${s.riskOvertimeMultiplier}`;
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
    const source = this.riskSql(tid, pid, s),
      where = query.type ? Prisma.sql`type=${query.type}` : Prisma.sql`1=1`;
    const binding = requestHash({ tenantId: tid, projectId: pid, type: query.type ?? null });
    let cursor: { type: string; id: string } | null = null;
    if (query.cursor) {
      try {
        const data = z
          .object({ type: riskTypeSchema, id: z.uuid(), binding: z.string() })
          .parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString()) as unknown);
        if (data.binding !== binding) throw new Error('Scope mismatch');
        cursor = data;
      } catch {
        throw new BusinessError(400, 'FIELD_VALIDATION', 'Invalid risk cursor.');
      }
    }
    const rows = z
      .array(rawRisk)
      .parse(
        await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (${source}) r WHERE ${where} ${cursor ? Prisma.sql`AND (type>${cursor.type} OR (type=${cursor.type} AND subjectId>${cursor.id}))` : Prisma.empty} ORDER BY type,subjectId LIMIT ${query.limit + 1}`,
      );
    const grouped = z
      .array(z.object({ type: riskTypeSchema, n }))
      .parse(
        await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ type,COUNT(*) AS n FROM (${source}) r GROUP BY type`,
      );
    for (const row of grouped) counts[row.type] = row.n;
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
        return {
          projectId: pid,
          dataAsOf: new Date().toISOString(),
          timezone: s.timezone,
          thresholds: this.thresholds(s),
          ...(await this.risksIn(tx, tid, pid, s, query, scope.project.status === 'archived')),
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
    if (!project) throw new BusinessError(404, 'NOT_FOUND');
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
      throw new BusinessError(400, 'FIELD_VALIDATION');
    const project = await tx.projects.findFirst({
      where: { id: projectId, tenantId },
      select: { status: true },
    });
    if (!project) throw new BusinessError(404, 'NOT_FOUND');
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
  async dashboard(actor: Actor, tid: string, pid: string, query: DashboardQuery) {
    await this.access.project(actor, tid, pid);
    return runHeavyQuery(tid, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tid, pid, { tx }),
          s = await this.settings(tx, tid),
          dataAsOf = new Date().toISOString();
        const statusRows = z
          .array(z.object({ status: z.string(), count: n }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ status,COUNT(*) AS count FROM tasks WHERE tenant_id=${tid} AND project_id=${pid} GROUP BY status`,
          );
        const statusDistribution = Object.fromEntries(
          ['todo', 'in_progress', 'blocked', 'done', 'cancelled'].map((status) => [status, 0]),
        );
        for (const row of statusRows) statusDistribution[row.status] = row.count;
        const done = statusDistribution.done ?? 0,
          cancelled = statusDistribution.cancelled ?? 0,
          effective = statusRows
            .filter((row) => row.status !== 'cancelled')
            .reduce((a, b) => a + b.count, 0);
        const loadRows = z
          .array(
            z.object({
              userId: z.string().nullable(),
              displayName: z.string().nullable(),
              taskCount: n,
              unestimatedTaskCount: n,
              estimateHours: amount,
            }),
          )
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ t.assignee_id AS userId,MAX(u.display_name) AS displayName,COUNT(*) AS taskCount,SUM(CASE WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 1 ELSE 0 END) AS unestimatedTaskCount,COALESCE(SUM(t.estimate_hours),0) AS estimateHours FROM tasks t LEFT JOIN users u ON u.id=t.assignee_id WHERE t.tenant_id=${tid} AND t.project_id=${pid} AND t.status IN ('todo','in_progress','blocked') GROUP BY t.assignee_id ORDER BY t.assignee_id LIMIT ${query.loadLimit} OFFSET ${query.loadOffset}`,
          );
        const totalLoad =
          z
            .array(z.object({ n }))
            .parse(
              await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS n FROM (SELECT assignee_id FROM tasks WHERE tenant_id=${tid} AND project_id=${pid} AND status IN ('todo','in_progress','blocked') GROUP BY assignee_id) x`,
            )[0]?.n ?? 0;
        const today = calendarDate(todayIn(s.timezone)),
          monday = new Date(today);
        monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
        const sunday = new Date(monday);
        sunday.setUTCDate(sunday.getUTCDate() + 6);
        const [interval] = z
          .array(z.object({ total: amount, task: amount, nonTask: amount, cancelled: amount }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COALESCE(SUM(e.hours),0) AS total,COALESCE(SUM(CASE WHEN e.task_id IS NOT NULL AND t.status<>'cancelled' THEN e.hours ELSE 0 END),0) AS task,COALESCE(SUM(CASE WHEN e.task_id IS NULL THEN e.hours ELSE 0 END),0) AS nonTask,COALESCE(SUM(CASE WHEN t.status='cancelled' THEN e.hours ELSE 0 END),0) AS cancelled FROM time_entries e LEFT JOIN tasks t ON t.id=e.task_id WHERE e.tenant_id=${tid} AND e.project_id=${pid} AND e.work_date>=${monday} AND e.work_date<=${sunday}`,
          );
        const cumulative = z
          .array(
            z.object({
              bucket: z.string(),
              taskCount: n,
              estimate: amount,
              actual: amount,
              deviation: amount,
            }),
          )
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CASE WHEN t.status='cancelled' THEN 'cancelled' WHEN t.estimate_hours IS NULL OR t.estimate_hours<=0 THEN 'unestimated' ELSE 'active' END AS bucket,COUNT(*) AS taskCount,COALESCE(SUM(t.estimate_hours),0) AS estimate,COALESCE(SUM(h.actual),0) AS actual,COALESCE(SUM(CASE WHEN t.estimate_hours>0 THEN COALESCE(h.actual,0)-t.estimate_hours ELSE 0 END),0) AS deviation FROM tasks t LEFT JOIN (${taskHourTotalsSql(tid, pid)}) h ON h.task_id=t.id WHERE t.tenant_id=${tid} AND t.project_id=${pid} GROUP BY bucket`,
          );
        const bucket = (name: string) => {
          const row = cumulative.find((item) => item.bucket === name);
          return {
            taskCount: row?.taskCount ?? 0,
            estimateHours: (row?.estimate ?? zero()).toFixed(2),
            actualHours: (row?.actual ?? zero()).toFixed(2),
            deviationHours: (row?.deviation ?? zero()).toFixed(2),
            deviationApplicable: name !== 'unestimated' && (row?.estimate ?? zero()).gt(0),
          };
        };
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
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (SELECT 'task' AS type,id,title,status,updated_at AS updatedAt FROM tasks WHERE tenant_id=${tid} AND project_id=${pid} UNION ALL SELECT 'requirement',id,title,status,updated_at FROM requirements WHERE tenant_id=${tid} AND project_id=${pid}) r ORDER BY updatedAt DESC,id DESC LIMIT 10`,
          );
        const risk = await this.risksIn(
          tx,
          tid,
          pid,
          s,
          { limit: 5 },
          scope.project.status === 'archived',
        );
        return {
          projectId: pid,
          dataAsOf,
          timezone: s.timezone,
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
            dateRange: { startDate: day(monday), endDate: day(sunday) },
            totalHours: (interval?.total ?? zero()).toFixed(2),
            taskHours: (interval?.task ?? zero()).toFixed(2),
            nonTaskHours: (interval?.nonTask ?? zero()).toFixed(2),
            cancelledTaskHours: (interval?.cancelled ?? zero()).toFixed(2),
            cumulative: {
              label: '整个任务累计' as const,
              active: bucket('active'),
              cancelled: bucket('cancelled'),
              unestimated: bucket('unestimated'),
            },
          },
          recent: recent.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
          risks: { total: risk.total, counts: risk.counts, preview: risk.items },
        };
      }),
    );
  }
}
