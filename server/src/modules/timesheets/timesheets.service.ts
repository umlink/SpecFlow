import { taskStatus } from '../work-items/work-item-status.js';
import { WorkCalendarService } from './work-calendar.service.js';
import { isProjectManager } from '../access/project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { hours, validateHours } from '../../common/utils/exact-hours.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { timeReportResult } from './dto/time-reports.dto.js';
import type {
  TimeReportQuery,
  TimeReportSubmit,
  TimeReportSource,
} from './dto/time-reports.dto.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { projectTimeFacts } from './project-time-facts.js';
import { entryTaskDimensionsSql } from './time-task-dimensions.js';
import {
  myDayItemSchema,
  validPersonalRange,
  entryListItemSchema,
  entryResponseSchema,
} from './dto/timesheets.dto.js';
import type {
  EntryCreate,
  EntryPatch,
  EntryResponse,
  EntriesQuery,
  SummaryQuery,
  MyTimeQuery,
  MyDayQuery,
} from './dto/timesheets.dto.js';

const decimal = z
  .unknown()
  .transform((value) =>
    hours(
      Prisma.Decimal.isDecimal(value)
        ? String(value)
        : z.union([z.string(), z.number()]).transform(String).parse(value),
    ),
  );
const integer = z
  .union([z.number(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const settingsSchema = z.object({
  timezone: z.string(),
  step: decimal,
  maximum: decimal,
  window: integer,
});
const lockedEntrySchema = z.object({
  id: z.string(),
  userId: z.string(),
  taskId: z.string().nullable(),
  workDate: z.date(),
  amount: decimal,
  note: z.string().nullable(),
  version: integer,
});
const MS_PER_DAY = 86_400_000;
const entryResponseSelect = {
  id: true,
  projectId: true,
  taskId: true,
  workDate: true,
  hours: true,
  note: true,
  version: true,
  userIdRelation: { select: { id: true, displayName: true } },
} as const;
const zero = () => new Prisma.Decimal(0);
const day = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class TimesheetsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly calendar: WorkCalendarService,
  ) {}
  private async getTimesheetSettings(
    tx: Prisma.TransactionClient,
    tenantId: string,
    { protect = true }: { protect?: boolean } = {},
  ) {
    const [settings] = z
      .array(settingsSchema)
      .parse(
        await tx.$queryRaw`SELECT timezone,timesheet_step_hours AS step,timesheet_daily_max_hours AS maximum,timesheet_edit_window_days AS \`window\` FROM tenant_settings WHERE tenant_id=${tenantId} ${protect ? Prisma.sql`FOR SHARE` : Prisma.empty}`,
      );
    if (!settings)
      throw new BusinessError(
        503,
        commonErrorCodes.DEPENDENCY_UNAVAILABLE,
        'Timesheet settings are missing.',
      );
    return settings;
  }
  private range(start: string, end: string) {
    const from = calendarDate(start),
      to = calendarDate(end);
    if (from > to)
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Start cannot follow end.');
    return { gte: from, lte: to };
  }
  async policy(actor: Actor, tenantId: string, projectId?: string) {
    return this.db.$transaction(async (tx) => {
      const scope = projectId
        ? await this.access.project(actor, tenantId, projectId, { tx })
        : null;
      if (!scope) await this.access.tenant(actor, tenantId, { tx, protect: false });
      const settings = await this.getTimesheetSettings(tx, tenantId, { protect: false });
      return {
        today: todayIn(settings.timezone),
        timezone: settings.timezone,
        stepHours: settings.step.toFixed(2),
        dailyMaxHours: settings.maximum.toFixed(2),
        editWindowDays: settings.window,
        canManage: scope !== null && isProjectManager(actor, scope),
        projectArchived: scope?.project.status === 'archived',
      };
    });
  }
  private assertEntryEditPermission(
    actor: Actor,
    scope: ProjectContext,
    userId: string,
    date: string,
    settings: z.infer<typeof settingsSchema>,
  ) {
    if (isProjectManager(actor, scope)) return;
    if (userId !== actor.userId) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    const age =
      (calendarDate(todayIn(settings.timezone)).getTime() - calendarDate(date).getTime()) /
      MS_PER_DAY;
    if (age >= settings.window) throw new BusinessError(403, 'EDIT_WINDOW_EXPIRED');
  }
  private async assertActiveProjectMember(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    userId: string,
  ) {
    const rows = z
      .array(z.object({ id: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT pm.id FROM project_members pm INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id INNER JOIN users u ON u.id=pm.user_id WHERE pm.tenant_id=${tenantId} AND pm.project_id=${projectId} AND pm.user_id=${userId} AND pm.status='active' AND tm.status='active' AND u.status='active' FOR SHARE`,
      );
    if (!rows.length)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'New time entries require an active project member.',
      );
  }
  private async lockAndValidateTasks(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      projectId: string;
      previousTaskId?: string | null;
      newTaskId: string | null;
      workDate: string;
      timezone: string;
    },
  ) {
    const { tenantId, projectId, previousTaskId, newTaskId, workDate, timezone } = input;
    // Moves lock both tasks in stable order. Only the destination constrains the work date.
    const taskIds = [previousTaskId, newTaskId];
    for (const taskId of [
      ...new Set(taskIds.filter((id): id is string => typeof id === 'string')),
    ].sort()) {
      const [task] = z
        .array(z.object({ status: z.string() }))
        .parse(
          await tx.$queryRaw`SELECT status FROM tasks WHERE id=${taskId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`,
        );
      if (!task) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (taskId === newTaskId && task.status === taskStatus.enum.cancelled) {
        const [cancel] = z
          .array(z.object({ at: z.date() }))
          .parse(
            await tx.$queryRaw`SELECT created_at AS at FROM task_status_history WHERE tenant_id=${tenantId} AND task_id=${taskId} AND to_status=${taskStatus.enum.cancelled} ORDER BY task_version DESC LIMIT 1 FOR SHARE`,
          );
        if (!cancel)
          throw new BusinessError(
            409,
            commonErrorCodes.STATE_CONFLICT,
            'Cancellation history is unavailable.',
          );
        if (workDate > todayIn(timezone, cancel.at))
          throw new BusinessError(
            400,
            commonErrorCodes.FIELD_VALIDATION,
            'Cancelled task time cannot follow the cancellation date.',
          );
      }
    }
  }
  private async getEntryResponse(tx: Prisma.TransactionClient, id: string): Promise<EntryResponse> {
    const row = await tx.timeEntries.findUniqueOrThrow({
      where: { id },
      select: entryResponseSelect,
    });
    return this.entryResponse(row);
  }
  private entryResponse(
    row: Prisma.TimeEntriesGetPayload<{
      select: typeof entryResponseSelect;
    }>,
  ): EntryResponse {
    return entryResponseSchema.parse({
      id: row.id,
      projectId: row.projectId,
      taskId: row.taskId,
      user: row.userIdRelation,
      workDate: day(row.workDate),
      hours: row.hours.toFixed(2),
      note: row.note,
      version: row.version,
    });
  }
  private async lockDailyTotal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    date: Date,
  ) {
    await tx.$executeRaw`INSERT INTO time_entry_daily_totals (tenant_id,user_id,work_date,total_hours,version,updated_at)
      VALUES (${tenantId},${userId},${date},0,0,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE tenant_id=tenant_id`;
  }
  private async addDailyHours(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    date: Date,
    amount: Prisma.Decimal,
    maximum: Prisma.Decimal,
  ) {
    await this.lockDailyTotal(tx, tenantId, userId, date);
    const affected = await tx.$executeRaw`UPDATE time_entry_daily_totals
      SET total_hours=total_hours+${amount}, version=version+1, updated_at=UTC_TIMESTAMP(3)
      WHERE tenant_id=${tenantId} AND user_id=${userId} AND work_date=${date} AND total_hours<=${maximum.minus(amount)}`;
    if (affected !== 1) throw new BusinessError(400, 'DAILY_HOURS_EXCEEDED');
  }
  private async adjustDailyTotals(
    tx: Prisma.TransactionClient,
    tenantId: string,
    old: { userId: string; date: string; amount: Prisma.Decimal } | null,
    next: { userId: string; date: string; amount: Prisma.Decimal } | null,
    maximum: Prisma.Decimal,
    lockEntry?: () => Promise<void>,
  ) {
    const changes = new Map<string, { userId: string; date: string; delta: Prisma.Decimal }>();
    for (const [item, sign] of [
      [old, -1],
      [next, 1],
    ] as const)
      if (item) {
        const key = item.userId + '/' + item.date;
        const prev = changes.get(key);
        changes.set(key, {
          userId: item.userId,
          date: item.date,
          delta: (prev?.delta ?? zero()).plus(item.amount.times(sign)),
        });
      }
    const totals = new Map<string, Prisma.Decimal>();
    for (const [key, item] of [...changes].sort(([a], [b]) => a.localeCompare(b))) {
      const date = calendarDate(item.date);
      await this.lockDailyTotal(tx, tenantId, item.userId, date);
      const [row] = z
        .array(z.object({ amount: decimal }))
        .parse(
          await tx.$queryRaw`SELECT total_hours AS amount FROM time_entry_daily_totals WHERE tenant_id=${tenantId} AND user_id=${item.userId} AND work_date=${date} FOR UPDATE`,
        );
      if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const value = row.amount.plus(item.delta);
      totals.set(key, value);
    }
    if (lockEntry) await lockEntry();
    for (const [key, item] of changes) {
      const value = totals.get(key);
      if (!value || value.lt(0))
        throw new BusinessError(
          503,
          commonErrorCodes.DEPENDENCY_UNAVAILABLE,
          'Daily aggregate is inconsistent.',
        );
      // Deletion only decreases; new settings must not prevent correcting old data.
      if (next && item.userId === next.userId && item.date === next.date && value.gt(maximum))
        throw new BusinessError(400, 'DAILY_HOURS_EXCEEDED');
    }
    for (const [key, item] of changes)
      await tx.timeEntryDailyTotals.update({
        where: {
          tenantId_userId_workDate: {
            tenantId,
            userId: item.userId,
            workDate: calendarDate(item.date),
          },
        },
        data: { totalHours: totals.get(key), version: { increment: 1 } },
      });
  }
  private async validateReplay(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    scope: ProjectContext,
    settings: z.infer<typeof settingsSchema>,
    result: EntryResponse,
  ) {
    const [row] = z
      .array(z.object({ userId: z.string(), workDate: z.date() }))
      .parse(
        await tx.$queryRaw`SELECT user_id AS userId,work_date AS workDate FROM time_entries WHERE id=${result.id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR SHARE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    this.assertEntryEditPermission(actor, scope, row.userId, day(row.workDate), settings);
    if (!isProjectManager(actor, scope) && result.user.id !== actor.userId)
      throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  }
  private key(
    actor: Actor,
    tenantId: string,
    key: string,
    scope: string,
    path: string,
    body: unknown,
    method: string,
  ) {
    if (typeof key !== 'string' || !key)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Idempotency-Key is required.',
      );
    return {
      tenantId,
      userId: actor.userId,
      key,
      scope,
      method,
      path: '/api/tenants/' + tenantId + path,
      body,
    };
  }

  private async insertEntry(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    userId: string,
    input: EntryCreate,
    amount: Prisma.Decimal,
    reportSourceKey: string | null = null,
  ): Promise<EntryResponse> {
    const row = await tx.timeEntries.create({
      data: {
        id: newId(),
        tenantId,
        projectId,
        userId,
        taskId: input.taskId ?? null,
        workDate: calendarDate(input.workDate),
        hours: amount,
        note: input.note ?? null,
        reportSourceKey,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
      select: entryResponseSelect,
    });
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action: 'time.create',
      objectType: 'time_entry',
      objectId: row.id,
    });
    return this.entryResponse(row);
  }

  private async resolveReportReferences(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    references: TimeReportQuery['references'],
  ) {
    const result: {
      projectId: string;
      type: 'task' | 'defect';
      id: string;
      code: string;
      title: string;
    }[] = [];
    for (const projectId of [
      ...new Set(references.map((reference) => reference.projectId)),
    ].sort()) {
      await this.access.project(actor, tenantId, projectId, { tx, protect: false });
      const codes = [
        ...new Set(
          references
            .filter((reference) => reference.projectId === projectId)
            .map((reference) => reference.code),
        ),
      ];
      const tasks = await tx.tasks.findMany({
        where: { tenantId, projectId, code: { in: codes } },
        select: { id: true, code: true, title: true },
      });
      const defects = await tx.defects.findMany({
        where: { tenantId, projectId, code: { in: codes } },
        select: { id: true, code: true, title: true },
      });
      for (const code of codes) {
        const type = /-[Tt]-[1-9]\d{0,9}$/.test(code) ? 'task' : 'defect';
        const candidates = type === 'task' ? tasks : defects;
        const item = candidates.find(
          (candidate) => candidate.code.toLowerCase() === code.toLowerCase(),
        );
        if (!item) throw new BusinessError(404, 'NOT_FOUND', '当前项目未找到指定任务或缺陷编号。');
        result.push({ ...item, projectId, type });
      }
    }
    return result;
  }

  async reportDay(actor: Actor, tenantId: string, input: TimeReportQuery) {
    return this.db.$transaction(
      async (tx) => {
        await this.access.tenant(actor, tenantId, { tx, protect: false });
        const settings = await this.getTimesheetSettings(tx, tenantId, { protect: false });
        const resolvedSources = await this.resolveReportReferences(
          tx,
          actor,
          tenantId,
          input.references,
        );
        const today = todayIn(settings.timezone);
        const calendarSettings = await tx.tenantSettings.findUniqueOrThrow({
          where: { tenantId },
          select: { workdays: true },
        });
        const workdays = z
          .array(z.number().int().min(1).max(7))
          .max(7)
          .parse(calendarSettings.workdays);
        const calendarDay = this.calendar.day(today, workdays);
        const workDate = calendarDate(today);
        const total = await tx.timeEntryDailyTotals.findUnique({
          where: { tenantId_userId_workDate: { tenantId, userId: actor.userId, workDate } },
        });
        const dayVersion = total?.version ?? 0;
        const signature = requestHash({
          tenantId,
          userId: actor.userId,
          personalTokenId: actor.personalTokenId ?? null,
          today,
          dayVersion,
        });
        let before: string | undefined;
        if (input.cursor) {
          const parsed = z
            .strictObject({ id: z.uuid(), signature: z.literal(signature) })
            .safeParse(this.readReportCursor(input.cursor));
          if (!parsed.success)
            throw new BusinessError(
              409,
              'VERSION_CONFLICT',
              '当天记录已变化或分页游标无效，请从首页重新读取。',
            );
          before = parsed.data.id;
        }
        const visibleProject: Prisma.TimeEntriesWhereInput = {
          projectIdRelation: {
            tenantId,
            projectMembersByProjectId: {
              some: { tenantId, userId: actor.userId, status: 'active' },
            },
          },
        };
        const ownDay = { tenantId, userId: actor.userId, workDate };
        const items = await tx.timeEntries.findMany({
          where: { ...ownDay, ...visibleProject, ...(before ? { id: { lt: before } } : {}) },
          orderBy: { id: 'desc' },
          take: input.limit + 1,
          include: {
            projectIdRelation: { select: { name: true } },
            taskIdRelation: { select: { code: true, title: true } },
          },
        });
        const hidden = await tx.timeEntries.count({ where: { ...ownDay, NOT: visibleProject } });
        const page = items.slice(0, input.limit);
        const last = page.at(-1);
        return {
          today,
          timezone: settings.timezone,
          stepHours: settings.step.toFixed(2),
          dailyMaxHours: settings.maximum.toFixed(2),
          editWindowDays: settings.window,
          totalHours: total?.totalHours.toFixed(2) ?? '0.00',
          dayVersion,
          hasRestrictedEntries: hidden > 0,
          resolvedSources,
          calendarDay,
          items: page.map((entry) => ({
            id: entry.id,
            projectId: entry.projectId,
            projectName: entry.projectIdRelation.name,
            taskId: entry.taskId,
            taskCode: entry.taskIdRelation?.code ?? null,
            taskTitle: entry.taskIdRelation?.title ?? null,
            hours: entry.hours.toFixed(2),
            note: entry.note,
            reportSourceKey: entry.reportSourceKey,
            version: entry.version,
          })),
          nextCursor:
            items.length > input.limit && last
              ? Buffer.from(JSON.stringify({ id: last.id, signature })).toString('base64url')
              : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private readReportCursor(cursor: string): unknown {
    try {
      return JSON.parse(Buffer.from(cursor, 'base64url').toString()) as unknown;
    } catch {
      return null;
    }
  }

  private reportKey(source: TimeReportSource): string {
    switch (source.type) {
      case 'task':
        return 'task:' + source.taskId;
      case 'defect':
        return 'defect:' + source.defectId;
      case 'activity':
        return 'activity:' + source.repositoryKey + ':' + source.activityId;
    }
  }

  private async lockReportSources(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: TimeReportSubmit,
    timezone: string,
  ) {
    const sources = new Set<string>();
    const defectCodes = new Map<string, string>();
    // Match the existing entry path: lock projects and task sources before the daily total.
    for (const entry of [...input.entries].sort((a, b) =>
      (a.projectId + this.reportKey(a.source)).localeCompare(
        b.projectId + this.reportKey(b.source),
      ),
    )) {
      const key = entry.projectId + ':' + this.reportKey(entry.source);
      if (sources.has(key)) throw new BusinessError(409, 'STATE_CONFLICT', '本批次包含重复事项。');
      sources.add(key);
      if (entry.source.type === 'task') {
        await this.lockAndValidateTasks(tx, {
          tenantId,
          projectId: entry.projectId,
          newTaskId: entry.source.taskId,
          workDate: input.workDate,
          timezone,
        });
      }
      if (entry.source.type === 'defect') {
        const [defect] = z.array(z.object({ code: z.string() })).parse(
          await tx.$queryRaw`
              SELECT code FROM defects WHERE id=${entry.source.defectId}
              AND tenant_id=${tenantId} AND project_id=${entry.projectId} FOR SHARE`,
        );
        if (!defect) throw new BusinessError(404, 'NOT_FOUND');
        defectCodes.set(key, defect.code);
      }
    }
    return defectCodes;
  }

  private async assertUnreportedSources(
    tx: Prisma.TransactionClient,
    scope: {
      tenantId: string;
      userId: string;
      workDate: Date;
      entries: TimeReportSubmit['entries'];
      defectCodes: ReadonlyMap<string, string>;
    },
  ) {
    const { tenantId, userId, workDate, entries, defectCodes } = scope;
    const existing = await tx.timeEntries.findMany({
      where: { tenantId, userId, workDate },
      select: { taskId: true, projectId: true, reportSourceKey: true, note: true },
    });
    for (const entry of entries) {
      const key = this.reportKey(entry.source);
      const defectCode = defectCodes.get(entry.projectId + ':' + key);
      const recorded = existing.some(
        (old) =>
          old.projectId === entry.projectId &&
          ((entry.source.type === 'task' && old.taskId === entry.source.taskId) ||
            old.reportSourceKey === key ||
            (defectCode !== undefined &&
              new RegExp('(^|[^A-Za-z0-9_-])' + defectCode + '(?![A-Za-z0-9_-])').test(
                old.note ?? '',
              ))),
      );
      if (recorded)
        throw new BusinessError(
          409,
          'STATE_CONFLICT',
          '所选任务或事项当天已经填报，请刷新后排除。',
        );
    }
  }

  async submitReport(actor: Actor, tenantId: string, input: TimeReportSubmit) {
    return dbTransaction(
      this.db,
      async (tx) => {
        await this.access.tenant(actor, tenantId, { tx });
        const settings = await this.getTimesheetSettings(tx, tenantId);
        const scopes = await this.access.writeProjects(
          tx,
          actor,
          tenantId,
          input.entries.map((entry) => entry.projectId),
        );
        return idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'time.report',
            key: input.idempotencyKey,
            method: 'POST',
            path: '/api/developer/timesheets/day/submit',
            body: { ...input, personalTokenId: actor.personalTokenId ?? null },
            validateReplay: async (result) => {
              const entries = await tx.timeEntries.findMany({
                where: { id: { in: result.entryIds }, tenantId, userId: actor.userId },
                select: { id: true, projectId: true, workDate: true },
              });
              const byId = new Map(entries.map((entry) => [entry.id, entry]));
              for (const id of result.entryIds) {
                const entry = byId.get(id);
                const scope = entry ? scopes.get(entry.projectId) : undefined;
                if (!entry || !scope) throw new BusinessError(404, 'NOT_FOUND');
                this.assertEntryEditPermission(
                  actor,
                  scope,
                  actor.userId,
                  day(entry.workDate),
                  settings,
                );
              }
            },
          },
          timeReportResult,
          async () => {
            if (input.workDate !== todayIn(settings.timezone))
              throw new BusinessError(
                409,
                'STATE_CONFLICT',
                '组织日期已变化，请重新读取当天记录。',
              );
            const amounts = input.entries.map((entry) => {
              validateHours(entry.hours, '0.50', '24.00');
              return validateHours(
                entry.hours,
                settings.step.toFixed(2),
                settings.maximum.toFixed(2),
              );
            });
            const submitted = amounts.reduce((sum, value) => sum.plus(value), zero());
            if (submitted.gt(24))
              throw new BusinessError(400, 'FIELD_VALIDATION', '本次上报不能超过 24 小时。');
            const defectCodes = await this.lockReportSources(
              tx,
              tenantId,
              input,
              settings.timezone,
            );
            const workDate = calendarDate(input.workDate);
            await this.lockDailyTotal(tx, tenantId, actor.userId, workDate);
            const total = await tx.timeEntryDailyTotals.findUniqueOrThrow({
              where: { tenantId_userId_workDate: { tenantId, userId: actor.userId, workDate } },
            });
            if (total.version !== input.expectedDayVersion)
              throw new BusinessError(
                409,
                'VERSION_CONFLICT',
                '当天工时已变化，请重新核查已填事项。',
              );
            await this.assertUnreportedSources(tx, {
              tenantId,
              userId: actor.userId,
              workDate,
              entries: input.entries,
              defectCodes,
            });
            const nextTotal = total.totalHours.plus(submitted);
            if (input.mode === 'daily_target' && !nextTotal.eq(hours(input.targetHours)))
              throw new BusinessError(409, 'STATE_CONFLICT', '已填加本次工时与当天目标不一致。');
            await this.addDailyHours(
              tx,
              tenantId,
              actor.userId,
              workDate,
              submitted,
              settings.maximum,
            );
            const entryIds: string[] = [];
            for (const [index, entry] of input.entries.entries()) {
              const amount = amounts[index];
              if (!amount) throw new BusinessError(400, 'FIELD_VALIDATION');
              const taskId = entry.source.type === 'task' ? entry.source.taskId : null;
              const saved = await this.insertEntry(
                tx,
                actor,
                tenantId,
                entry.projectId,
                actor.userId,
                { taskId, workDate: input.workDate, hours: entry.hours, note: entry.note },
                amount,
                taskId ? null : this.reportKey(entry.source),
              );
              entryIds.push(saved.id);
            }
            return {
              mode: input.mode,
              workDate: input.workDate,
              submittedHours: submitted.toFixed(2),
              totalHours: nextTotal.toFixed(2),
              dayVersion: total.version + 1,
              entryIds,
            };
          },
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 15000 },
    );
  }

  async create(actor: Actor, tenantId: string, projectId: string, input: EntryCreate, key: string) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const settings = await this.getTimesheetSettings(tx, tenantId);
      const userId = input.userId ?? actor.userId;
      this.assertEntryEditPermission(actor, scope, userId, input.workDate, settings);
      if (input.workDate > todayIn(settings.timezone))
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          'Future work date is not allowed.',
        );
      const amount = validateHours(
        input.hours,
        settings.step.toString(),
        Prisma.Decimal.min(settings.maximum, '99.99').toString(),
      );
      // The write scope already locks the active actor and their organization/project memberships.
      if (userId !== actor.userId)
        await this.assertActiveProjectMember(tx, tenantId, projectId, userId);
      await this.lockAndValidateTasks(tx, {
        tenantId,
        projectId,
        newTaskId: input.taskId ?? null,
        workDate: input.workDate,
        timezone: settings.timezone,
      });
      return idempotent(
        tx,
        {
          ...this.key(
            actor,
            tenantId,
            key,
            'time.create',
            '/projects/' + projectId + '/time-entries',
            input,
            'POST',
          ),
          validateReplay: (result: EntryResponse) =>
            this.validateReplay(tx, actor, tenantId, projectId, scope, settings, result),
        },
        entryResponseSchema,
        async () => {
          const workDate = calendarDate(input.workDate);
          await this.addDailyHours(tx, tenantId, userId, workDate, amount, settings.maximum);
          return this.insertEntry(tx, actor, tenantId, projectId, userId, input, amount);
        },
      );
    });
  }

  async update(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    input: EntryPatch,
    key: string,
  ) {
    return this.change(actor, tenantId, projectId, id, input, key, false);
  }
  async remove(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    version: number,
    key: string,
  ) {
    await this.change(actor, tenantId, projectId, id, { version }, key, true);
  }
  private async change(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    input: EntryPatch,
    key: string,
    deleting: boolean,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const settings = await this.getTimesheetSettings(tx, tenantId);
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      return idempotent(
        tx,
        {
          ...this.key(
            actor,
            tenantId,
            key,
            deleting ? 'time.delete' : 'time.update',
            '/projects/' + projectId + '/time-entries/' + id,
            input,
            deleting ? 'DELETE' : 'PATCH',
          ),
          validateReplay: async (result) => {
            if (!deleting) {
              const entry = entryResponseSchema.parse(result);
              await this.validateReplay(tx, actor, tenantId, projectId, scope, settings, entry);
            }
          },
        },
        z.union([entryResponseSchema, z.strictObject({})]),
        async () => {
          const old = await tx.timeEntries.findFirst({ where: { id, tenantId, projectId } });
          if (!old) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (old.version !== input.version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          this.assertEntryEditPermission(actor, scope, old.userId, day(old.workDate), settings);
          const userId = input.userId ?? old.userId,
            date = input.workDate ?? day(old.workDate),
            taskId = input.taskId === undefined ? old.taskId : input.taskId;
          let amount = old.hours;
          if (!deleting) {
            this.assertEntryEditPermission(actor, scope, userId, date, settings);
            if (date > todayIn(settings.timezone))
              throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
            amount = validateHours(
              input.hours ?? old.hours.toString(),
              settings.step.toString(),
              Prisma.Decimal.min(settings.maximum, '99.99').toString(),
            );
            if (userId !== old.userId)
              await this.assertActiveProjectMember(tx, tenantId, projectId, userId);
          }
          await this.lockAndValidateTasks(tx, {
            tenantId,
            projectId,
            previousTaskId: old.taskId,
            newTaskId: deleting ? null : taskId,
            workDate: date,
            timezone: settings.timezone,
          });
          await this.adjustDailyTotals(
            tx,
            tenantId,
            { userId: old.userId, date: day(old.workDate), amount: old.hours },
            deleting ? null : { userId, date, amount },
            settings.maximum,
            async () => {
              const [current] = z
                .array(lockedEntrySchema)
                .parse(
                  await tx.$queryRaw`SELECT id,user_id AS userId,task_id AS taskId,work_date AS workDate,hours AS amount,note,version FROM time_entries WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`,
                );
              if (!current) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
              if (current.version !== input.version || current.version !== old.version)
                throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            },
          );
          if (deleting) await tx.timeEntries.delete({ where: { id, version: input.version } });
          else
            await tx.timeEntries.update({
              where: { id, version: input.version },
              data: {
                userId,
                taskId,
                ...(taskId !== old.taskId || userId !== old.userId
                  ? { reportSourceKey: null }
                  : {}),
                workDate: calendarDate(date),
                hours: amount,
                ...(input.note !== undefined ? { note: input.note } : {}),
                updatedBy: actor.userId,
                version: { increment: 1 },
              },
            });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: deleting ? 'time.delete' : 'time.update',
            objectType: 'time_entry',
            objectId: id,
          });
          return deleting ? {} : this.getEntryResponse(tx, id);
        },
      );
    });
  }

  async list(actor: Actor, tenantId: string, projectId: string, input: EntriesQuery) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx });
      const manager = isProjectManager(actor, scope);
      if (input.userId && input.userId !== actor.userId && !manager)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      const where: Prisma.TimeEntriesWhereInput = {
        tenantId,
        projectId,
        workDate: this.range(input.startDate, input.endDate),
        ...(input.nonTask ? { taskId: null } : input.taskId ? { taskId: input.taskId } : {}),
        ...(input.requirementId || input.iterationId
          ? {
              taskIdRelation: {
                is: {
                  tenantId,
                  projectId,
                  requirementId: input.requirementId,
                  iterationId: input.iterationId,
                },
              },
            }
          : {}),
        ...(!manager || input.userId ? { userId: input.userId ?? actor.userId } : {}),
      };
      const signature = requestHash({
        tenantId,
        projectId,
        ...input,
        cursor: null,
        limit: 0,
        userId: input.userId ?? null,
        taskId: input.taskId ?? null,
      });
      let cursor: { id: string; date: string } | null = null;
      if (input.cursor) {
        try {
          const parsed = z
            .object({ id: z.uuid(), date: z.string(), signature: z.string() })
            .parse(JSON.parse(Buffer.from(input.cursor, 'base64url').toString()) as unknown);
          if (parsed.signature !== signature) throw new Error('Filter mismatch');
          calendarDate(parsed.date);
          cursor = parsed;
        } catch {
          throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Invalid list cursor.');
        }
      }
      const rows = await tx.timeEntries.findMany({
        where: {
          ...where,
          ...(cursor
            ? {
                OR: [
                  { workDate: { lt: calendarDate(cursor.date) } },
                  { workDate: calendarDate(cursor.date), id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          projectId: true,
          taskId: true,
          workDate: true,
          hours: true,
          note: true,
          version: true,
          userIdRelation: { select: { id: true, displayName: true, avatarUrl: true } },
        },
        orderBy: [{ workDate: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
      });
      const hasMore = rows.length > input.limit,
        visible = rows.slice(0, input.limit),
        last = visible.at(-1);
      return {
        items: visible.map((row) =>
          entryListItemSchema.parse({
            id: row.id,
            projectId: row.projectId,
            taskId: row.taskId,
            user: row.userIdRelation,
            workDate: day(row.workDate),
            hours: row.hours.toFixed(2),
            note: row.note,
            version: row.version,
          }),
        ),
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last
              ? Buffer.from(
                  JSON.stringify({ id: last.id, date: day(last.workDate), signature }),
                ).toString('base64url')
              : null,
        },
        total: !cursor && !hasMore ? rows.length : await tx.timeEntries.count({ where }),
      };
    });
  }

  async summary(actor: Actor, tenantId: string, projectId: string, input: SummaryQuery) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, { tx });
        const settings = await this.getTimesheetSettings(tx, tenantId, { protect: false });
        if (
          !isProjectManager(actor, scope) &&
          ((input.userId && input.userId !== actor.userId) || input.groupBy === 'user')
        )
          throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
        const range = this.range(input.startDate, input.endDate),
          statsAsOf = new Date().toISOString();
        const userCondition = input.userId
          ? Prisma.sql`AND e.user_id=${input.userId}`
          : Prisma.empty;
        const taskCondition = input.taskId
          ? Prisma.sql`AND e.task_id=${input.taskId}`
          : Prisma.empty;
        const dimensions = entryTaskDimensionsSql(
          tenantId,
          projectId,
          Prisma.sql`e.task_id`,
          input,
        );
        const entryWhere = Prisma.sql`e.tenant_id=${tenantId} AND e.project_id=${projectId} AND e.work_date>=${range.gte} AND e.work_date<=${range.lte} ${userCondition} ${taskCondition} ${dimensions}`;
        const facts = await projectTimeFacts(tx, tenantId, projectId, {
          startDate: input.startDate,
          endDate: input.endDate,
          ...(input.userId ? { userId: input.userId } : {}),
          ...(input.taskId ? { taskId: input.taskId } : {}),
          requirementId: input.requirementId,
          iterationId: input.iterationId,
        });
        let selectionBasis:
          'project_tasks' | 'explicit_task' | 'member_historical_entries' | 'filtered_tasks' =
          'project_tasks';
        if (input.userId) selectionBasis = 'member_historical_entries';
        else if (input.taskId) selectionBasis = 'explicit_task';
        else if (input.requirementId || input.iterationId) selectionBasis = 'filtered_tasks';
        const byTask =
          input.groupBy === 'task'
            ? z
                .array(z.object({ taskId: z.string().nullable(), hours: decimal }))
                .parse(
                  await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.task_id AS taskId,SUM(e.hours) AS hours FROM time_entries e ${input.userId && !input.taskId ? Prisma.sql`FORCE INDEX (idx_te_project_user_date)` : Prisma.sql`FORCE INDEX (idx_te_project_task_hours)`} WHERE ${entryWhere} GROUP BY e.task_id ORDER BY e.task_id LIMIT ${input.limit} OFFSET ${input.offset}`,
                )
                .map((row) => ({ taskId: row.taskId, hours: row.hours.toFixed(2) }))
            : [];
        let groupCount = facts.taskGroupCount;
        let members: { userId: string; displayName: string; hours: string }[] | undefined;
        if (input.groupBy === 'user') {
          const counts = z.array(z.object({ n: integer })).parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(DISTINCT e.user_id) AS n
              FROM time_entries e WHERE ${entryWhere}`,
          );
          groupCount = counts[0]?.n ?? 0;
          const rows = z
            .array(z.object({ userId: z.string(), displayName: z.string(), hours: decimal }))
            .parse(
              await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.user_id AS userId, u.display_name AS displayName, SUM(e.hours) AS hours
              FROM time_entries e JOIN users u ON u.id=e.user_id
              WHERE ${entryWhere} GROUP BY e.user_id,u.display_name
              ORDER BY SUM(e.hours) DESC,e.user_id LIMIT ${input.limit} OFFSET ${input.offset}`,
            );
          members = rows.map((row) => ({ ...row, hours: row.hours.toFixed(2) }));
        }
        return {
          dateRange: { startDate: input.startDate, endDate: input.endDate },
          timezone: settings.timezone,
          statsAsOf,
          interval: {
            totalHours: facts.interval.totalHours,
            taskHours: facts.interval.taskHours,
            nonTaskHours: facts.interval.nonTaskHours,
            cancelledTaskHours: facts.interval.cancelledTaskHours,
            byTask,
            groupCount,
          },
          cumulative: {
            label: '整个任务累计' as const,
            selectionBasis,
            active: facts.cumulative.active,
            cancelled: facts.cumulative.cancelled,
            unestimated: facts.cumulative.unestimated,
          },
          ...(members ? { members } : {}),
          offset: input.offset,
          limit: input.limit,
        };
      }),
    );
  }
  private async myTimeScope(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    input: Pick<MyTimeQuery, 'startDate' | 'endDate' | 'projectId'>,
    allowMonth = false,
  ) {
    await this.access.tenant(actor, tenantId, { tx, protect: false });
    const range = this.range(input.startDate, input.endDate),
      length = (range.lte.getTime() - range.gte.getTime()) / MS_PER_DAY + 1;
    if (!validPersonalRange(input.startDate, input.endDate, allowMonth))
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Unsupported personal time date range.',
      );
    if (input.projectId) await this.access.project(actor, tenantId, input.projectId, { tx });
    const where = Prisma.sql`e.tenant_id=${tenantId} AND e.user_id=${actor.userId} AND e.work_date>=${range.gte} AND e.work_date<=${range.lte} AND pm.tenant_id=${tenantId} AND pm.user_id=${actor.userId} AND pm.status='active' ${input.projectId ? Prisma.sql`AND e.project_id=${input.projectId}` : Prisma.empty}`;
    return { range, length, where };
  }
  async myDayEntries(actor: Actor, tenantId: string, input: MyDayQuery) {
    return this.db.$transaction(async (tx) => {
      const { where } = await this.myTimeScope(tx, actor, tenantId, {
        startDate: input.date,
        endDate: input.date,
      });
      const signature = requestHash({ tenantId, userId: actor.userId, date: input.date });
      let before = Prisma.empty;
      if (input.cursor) {
        try {
          const cursor = z
            .object({ id: z.uuid(), signature: z.literal(signature) })
            .parse(JSON.parse(Buffer.from(input.cursor, 'base64url').toString()) as unknown);
          before = Prisma.sql`AND e.id < ${cursor.id}`;
        } catch {
          throw new BusinessError(
            400,
            commonErrorCodes.FIELD_VALIDATION,
            'Invalid day entries cursor.',
          );
        }
      }
      const rows = z.array(myDayItemSchema.extend({ hours: decimal })).parse(
        await tx.$queryRaw`
        SELECT e.id, p.name AS projectName, t.title AS taskTitle, e.hours, e.note
        FROM time_entries e
        INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id
        INNER JOIN projects p ON p.tenant_id=e.tenant_id AND p.id=e.project_id
        LEFT JOIN tasks t ON t.tenant_id=e.tenant_id AND t.project_id=e.project_id AND t.id=e.task_id
        WHERE ${where} ${before} ORDER BY e.id DESC LIMIT ${input.limit + 1}`,
      );
      const items = rows
        .slice(0, input.limit)
        .map((row) => ({ ...row, hours: row.hours.toFixed(2) }));
      const last = items.at(-1);
      const nextCursor =
        rows.length > input.limit && last
          ? Buffer.from(JSON.stringify({ id: last.id, signature })).toString('base64url')
          : null;
      return { items, nextCursor };
    });
  }
  async myTimeSummary(actor: Actor, tenantId: string, input: MyTimeQuery) {
    return this.db.$transaction(async (tx) => {
      const { range, length, where } = await this.myTimeScope(tx, actor, tenantId, input, true);
      const settings = await this.getTimesheetSettings(tx, tenantId, { protect: false });
      const daily = z
        .array(z.object({ date: z.date(), amount: decimal }))
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.work_date AS date,SUM(e.hours) AS amount FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.work_date`,
        );
      const dates = Array.from({ length }, (_, index) =>
          day(new Date(range.gte.getTime() + index * MS_PER_DAY)),
        ),
        dailyTotals = Object.fromEntries(dates.map((date) => [date, '0.00']));
      let total = zero();
      for (const row of daily) {
        dailyTotals[day(row.date)] = row.amount.toFixed(2);
        total = total.plus(row.amount);
      }
      return {
        dateRange: { startDate: input.startDate, endDate: input.endDate },
        timezone: settings.timezone,
        dailyTotals,
        totalHours: total.toFixed(2),
      };
    });
  }
  async myTime(actor: Actor, tenantId: string, input: MyTimeQuery) {
    return this.db.$transaction(async (tx) => {
      const { range, length, where } = await this.myTimeScope(tx, actor, tenantId, input);
      const settings = await this.getTimesheetSettings(tx, tenantId, { protect: false });
      const groups = z
        .array(z.object({ projectId: z.string(), taskId: z.string().nullable(), total: decimal }))
        .parse(
          await tx.$queryRaw`SELECT e.project_id AS projectId,e.task_id AS taskId,SUM(e.hours) AS total FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.project_id,e.task_id ORDER BY e.project_id,e.task_id LIMIT ${input.limit} OFFSET ${input.offset}`,
        );
      const totalRows =
        z
          .array(z.object({ n: integer }))
          .parse(
            await tx.$queryRaw`SELECT COUNT(*) AS n FROM (SELECT e.project_id,e.task_id FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.project_id,e.task_id) x`,
          )[0]?.n ?? 0;
      const daily = z
        .array(z.object({ date: z.date(), amount: decimal }))
        .parse(
          await tx.$queryRaw`SELECT e.work_date AS date,SUM(e.hours) AS amount FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.work_date`,
        );
      const dates = Array.from({ length }, (_, index) =>
        day(new Date(range.gte.getTime() + index * MS_PER_DAY)),
      );
      const blank = () => Object.fromEntries(dates.map((date) => [date, '0.00']));
      const dailyTotals = blank();
      let total = zero();
      for (const row of daily) {
        dailyTotals[day(row.date)] = row.amount.toFixed(2);
        total = total.plus(row.amount);
      }
      const cells = groups.length
        ? z
            .array(
              z.object({
                projectId: z.string(),
                taskId: z.string().nullable(),
                date: z.date(),
                amount: decimal,
              }),
            )
            .parse(
              await tx.$queryRaw`SELECT e.project_id AS projectId,e.task_id AS taskId,e.work_date AS date,SUM(e.hours) AS amount FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} AND (${Prisma.join(
                groups.map(
                  (group) =>
                    Prisma.sql`(e.project_id=${group.projectId} AND e.task_id <=> ${group.taskId})`,
                ),
                ' OR ',
              )}) GROUP BY e.project_id,e.task_id,e.work_date`,
            )
        : [];
      const projectLabels = await tx.projects.findMany({
        where: { tenantId, id: { in: groups.map((group) => group.projectId) } },
        select: { id: true, name: true, status: true },
      });
      const taskLabels = await tx.tasks.findMany({
        where: {
          tenantId,
          id: { in: groups.flatMap((group) => (group.taskId ? [group.taskId] : [])) },
        },
        select: { id: true, title: true, code: true },
      });
      return {
        dateRange: { startDate: input.startDate, endDate: input.endDate },
        timezone: settings.timezone,
        rows: groups.map((group) => {
          const hoursByDate = blank();
          for (const cell of cells)
            if (cell.projectId === group.projectId && cell.taskId === group.taskId)
              hoursByDate[day(cell.date)] = cell.amount.toFixed(2);
          return {
            projectId: group.projectId,
            projectName:
              projectLabels.find((project) => project.id === group.projectId)?.name ?? '项目',
            projectArchived:
              projectLabels.find((project) => project.id === group.projectId)?.status ===
              'archived',
            taskId: group.taskId,
            taskTitle: taskLabels.find((task) => task.id === group.taskId)?.title ?? null,
            taskCode: taskLabels.find((task) => task.id === group.taskId)?.code ?? null,
            hoursByDate,
            totalHours: group.total.toFixed(2),
          };
        }),
        totalRows,
        offset: input.offset,
        limit: input.limit,
        dailyTotals,
        totalHours: total.toFixed(2),
      };
    });
  }
  async myTimeRows(actor: Actor, tenantId: string, input: MyTimeQuery) {
    return this.db.$transaction(async (tx) => {
      const { range, where } = await this.myTimeScope(tx, actor, tenantId, input);
      const groups = z
        .array(z.object({ projectId: z.string(), taskId: z.string().nullable(), total: decimal }))
        .parse(
          await tx.$queryRaw`SELECT e.project_id AS projectId,e.task_id AS taskId,SUM(e.hours) AS total FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.project_id,e.task_id ORDER BY e.project_id,e.task_id LIMIT ${input.limit} OFFSET ${input.offset}`,
        );
      const totalRows =
        z
          .array(z.object({ n: integer }))
          .parse(
            await tx.$queryRaw`SELECT COUNT(*) AS n FROM (SELECT e.project_id,e.task_id FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.project_id,e.task_id) x`,
          )[0]?.n ?? 0;
      const cells = groups.length
        ? z
            .array(
              z.object({
                projectId: z.string(),
                taskId: z.string().nullable(),
                date: z.date(),
                amount: decimal,
              }),
            )
            .parse(
              await tx.$queryRaw`SELECT e.project_id AS projectId,e.task_id AS taskId,e.work_date AS date,SUM(e.hours) AS amount FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} AND (${Prisma.join(
                groups.map(
                  (group) =>
                    Prisma.sql`(e.project_id=${group.projectId} AND e.task_id <=> ${group.taskId})`,
                ),
                ' OR ',
              )}) GROUP BY e.project_id,e.task_id,e.work_date`,
            )
        : [];
      const projectLabels = await tx.projects.findMany({
        where: { tenantId, id: { in: groups.map((group) => group.projectId) } },
        select: { id: true, name: true, status: true },
      });
      const taskLabels = await tx.tasks.findMany({
        where: {
          tenantId,
          id: { in: groups.flatMap((group) => (group.taskId ? [group.taskId] : [])) },
        },
        select: { id: true, title: true, code: true },
      });
      const dates = Array.from(
        { length: (range.lte.getTime() - range.gte.getTime()) / MS_PER_DAY + 1 },
        (_, index) => day(new Date(range.gte.getTime() + index * MS_PER_DAY)),
      );
      const blank = () => Object.fromEntries(dates.map((date) => [date, '0.00']));
      return {
        dateRange: { startDate: input.startDate, endDate: input.endDate },
        rows: groups.map((group) => {
          const hoursByDate = blank();
          for (const cell of cells)
            if (cell.projectId === group.projectId && cell.taskId === group.taskId)
              hoursByDate[day(cell.date)] = cell.amount.toFixed(2);
          return {
            projectId: group.projectId,
            projectName:
              projectLabels.find((project) => project.id === group.projectId)?.name ?? '项目',
            projectArchived:
              projectLabels.find((project) => project.id === group.projectId)?.status ===
              'archived',
            taskId: group.taskId,
            taskTitle: taskLabels.find((task) => task.id === group.taskId)?.title ?? null,
            taskCode: taskLabels.find((task) => task.id === group.taskId)?.code ?? null,
            hoursByDate,
            totalHours: group.total.toFixed(2),
          };
        }),
        totalRows,
        offset: input.offset,
        limit: input.limit,
      };
    });
  }
}
