import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { fromZonedTime } from 'date-fns-tz';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId } from '../../common/utils/id.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { hours, validateHours } from '../../common/utils/exact-hours.js';
import { idempotent, requestHash } from '../../common/utils/idempotency.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { projectTimeFacts } from './project-time-facts.js';
import { entryResponseSchema } from './dto/timesheets.dto.js';
import type {
  EntryCreate,
  EntryPatch,
  EntryResponse,
  EntriesQuery,
  SummaryQuery,
  MyTimeQuery,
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
  workdays: z.array(z.number().int().min(1).max(7)),
  dailyHours: decimal,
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
const zero = () => new Prisma.Decimal(0);
const day = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class TimesheetsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  private manager(actor: Actor, scope: ProjectContext) {
    return (
      ['owner', 'admin'].includes(scope.member.role) ||
      (scope.projectMember?.role === 'leader' && scope.project.leaderId === actor.userId)
    );
  }
  private async settings(tx: Prisma.TransactionClient, tenantId: string, protect = true) {
    const [settings] = z
      .array(settingsSchema)
      .parse(
        await tx.$queryRaw`SELECT timezone,timesheet_step_hours AS step,timesheet_daily_max_hours AS maximum,timesheet_edit_window_days AS \`window\`,workdays,standard_daily_hours AS dailyHours FROM tenant_settings WHERE tenant_id=${tenantId} ${protect ? Prisma.sql`FOR SHARE` : Prisma.empty}`,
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
      const settings = await this.settings(tx, tenantId, false);
      return {
        today: todayIn(settings.timezone),
        timezone: settings.timezone,
        stepHours: settings.step.toFixed(2),
        dailyMaxHours: settings.maximum.toFixed(2),
        editWindowDays: settings.window,
        canManage: scope !== null && this.manager(actor, scope),
        projectArchived: scope?.project.status === 'archived',
      };
    });
  }
  private owner(
    actor: Actor,
    scope: ProjectContext,
    userId: string,
    date: string,
    settings: z.infer<typeof settingsSchema>,
  ) {
    if (this.manager(actor, scope)) return;
    if (userId !== actor.userId) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    const age =
      (calendarDate(todayIn(settings.timezone)).getTime() - calendarDate(date).getTime()) /
      86400000;
    if (age >= settings.window) throw new BusinessError(403, 'EDIT_WINDOW_EXPIRED');
  }
  private async target(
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
  private async tasks(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    taskIds: (string | null | undefined)[],
    workDate: string,
    timezone: string,
    newTaskId: string | null,
  ) {
    for (const taskId of [
      ...new Set(taskIds.filter((id): id is string => typeof id === 'string')),
    ].sort()) {
      const [task] = z
        .array(z.object({ status: z.string() }))
        .parse(
          await tx.$queryRaw`SELECT status FROM tasks WHERE id=${taskId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`,
        );
      if (!task) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (taskId === newTaskId && task.status === 'cancelled') {
        const [cancel] = z
          .array(z.object({ at: z.date() }))
          .parse(
            await tx.$queryRaw`SELECT created_at AS at FROM task_status_history WHERE tenant_id=${tenantId} AND task_id=${taskId} AND to_status='cancelled' ORDER BY task_version DESC LIMIT 1 FOR SHARE`,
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
  private async response(tx: Prisma.TransactionClient, id: string): Promise<EntryResponse> {
    const row = await tx.timeEntries.findUniqueOrThrow({
      where: { id },
      include: { userIdRelation: { select: { id: true, displayName: true } } },
    });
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
  private async adjust(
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
      await tx.$executeRaw`INSERT INTO time_entry_daily_totals (tenant_id,user_id,work_date,total_hours,version,updated_at) VALUES (${tenantId},${item.userId},${date},0,0,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE tenant_id=tenant_id`;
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
    this.owner(actor, scope, row.userId, day(row.workDate), settings);
    if (!this.manager(actor, scope) && result.user.id !== actor.userId)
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

  async create(actor: Actor, tenantId: string, projectId: string, input: EntryCreate, key: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const settings = await this.settings(tx, tenantId);
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const userId = input.userId ?? actor.userId;
      this.owner(actor, scope, userId, input.workDate, settings);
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
      await this.target(tx, tenantId, projectId, userId);
      await this.tasks(
        tx,
        tenantId,
        projectId,
        [input.taskId],
        input.workDate,
        settings.timezone,
        input.taskId ?? null,
      );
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
          await this.adjust(
            tx,
            tenantId,
            null,
            { userId, date: input.workDate, amount },
            settings.maximum,
          );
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
              createdBy: actor.userId,
              updatedBy: actor.userId,
            },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'time.create',
            objectType: 'time_entry',
            objectId: row.id,
          });
          return this.response(tx, row.id);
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
      const settings = await this.settings(tx, tenantId);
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
          this.owner(actor, scope, old.userId, day(old.workDate), settings);
          const userId = input.userId ?? old.userId,
            date = input.workDate ?? day(old.workDate),
            taskId = input.taskId === undefined ? old.taskId : input.taskId;
          let amount = old.hours;
          if (!deleting) {
            this.owner(actor, scope, userId, date, settings);
            if (date > todayIn(settings.timezone))
              throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
            amount = validateHours(
              input.hours ?? old.hours.toString(),
              settings.step.toString(),
              Prisma.Decimal.min(settings.maximum, '99.99').toString(),
            );
            if (userId !== old.userId) await this.target(tx, tenantId, projectId, userId);
          }
          await this.tasks(
            tx,
            tenantId,
            projectId,
            [old.taskId, ...(!deleting ? [taskId] : [])],
            date,
            settings.timezone,
            deleting ? null : taskId,
          );
          await this.adjust(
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
          return deleting ? {} : this.response(tx, id);
        },
      );
    });
  }

  async list(actor: Actor, tenantId: string, projectId: string, input: EntriesQuery) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx });
      const manager = this.manager(actor, scope);
      if (input.userId && input.userId !== actor.userId && !manager)
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
      const where: Prisma.TimeEntriesWhereInput = {
        tenantId,
        projectId,
        workDate: this.range(input.startDate, input.endDate),
        ...(input.nonTask ? { taskId: null } : input.taskId ? { taskId: input.taskId } : {}),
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
        include: { userIdRelation: { select: { id: true, displayName: true } } },
        orderBy: [{ workDate: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
      });
      const hasMore = rows.length > input.limit,
        visible = rows.slice(0, input.limit),
        last = visible.at(-1);
      return {
        items: visible.map((row) =>
          entryResponseSchema.parse({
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
        total: await tx.timeEntries.count({ where }),
      };
    });
  }

  async summary(actor: Actor, tenantId: string, projectId: string, input: SummaryQuery) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, { tx });
        const settings = await this.settings(tx, tenantId, false);
        if (
          !this.manager(actor, scope) &&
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
        const entryWhere = Prisma.sql`e.tenant_id=${tenantId} AND e.project_id=${projectId} AND e.work_date>=${range.gte} AND e.work_date<=${range.lte} ${userCondition} ${taskCondition}`;
        const facts = await projectTimeFacts(tx, tenantId, projectId, {
          startDate: input.startDate,
          endDate: input.endDate,
          ...(input.userId ? { userId: input.userId } : {}),
          ...(input.taskId ? { taskId: input.taskId } : {}),
        });
        const byTask =
          input.groupBy === 'task'
            ? z
                .array(z.object({ taskId: z.string().nullable(), hours: decimal }))
                .parse(
                  await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.task_id AS taskId,SUM(e.hours) AS hours FROM time_entries e ${input.userId && !input.taskId ? Prisma.sql`FORCE INDEX (idx_te_project_user_date)` : Prisma.sql`FORCE INDEX (idx_te_project_task_hours)`} WHERE ${entryWhere} GROUP BY e.task_id ORDER BY e.task_id LIMIT ${input.limit} OFFSET ${input.offset}`,
                )
                .map((row) => ({ taskId: row.taskId, hours: row.hours.toFixed(2) }))
            : [];
        const reference = await this.referenceMembers(
          tx,
          tenantId,
          projectId,
          input.startDate,
          input.endDate,
          settings.timezone,
          input.userId,
        );
        const memberIds = reference.ids;
        const groupCount =
          input.groupBy !== 'user'
            ? facts.taskGroupCount
            : input.userId
              ? Number(facts.taskGroupCount > 0)
              : input.taskId
                ? (z
                    .array(z.object({ n: integer }))
                    .parse(
                      await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(DISTINCT e.user_id) AS n FROM time_entries e FORCE INDEX (idx_te_project_task_hours) WHERE ${entryWhere}`,
                    )[0]?.n ?? 0)
                : reference.entryMemberCount;
        const dayCount = this.workdays(input.startDate, input.endDate, settings.workdays),
          capacity = settings.dailyHours.times(memberIds.length).times(dayCount);
        const members =
          input.groupBy === 'user'
            ? z
                .array(z.object({ userId: z.string(), hours: decimal }))
                .parse(
                  await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.user_id AS userId,SUM(e.hours) AS hours
 FROM (SELECT DISTINCT e.user_id FROM time_entries e ${input.taskId ? Prisma.sql`FORCE INDEX (idx_te_project_task_hours)` : Prisma.sql`FORCE INDEX (idx_te_project_user_date)`} WHERE ${entryWhere} ORDER BY e.user_id LIMIT ${input.limit} OFFSET ${input.offset}) selected
 STRAIGHT_JOIN time_entries e FORCE INDEX (idx_te_project_user_date) ON e.user_id=selected.user_id
 WHERE ${entryWhere} GROUP BY e.user_id ORDER BY e.user_id`,
                )
                .map((row) => ({ userId: row.userId, hours: row.hours.toFixed(2) }))
            : undefined;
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
            selectionBasis: input.userId
              ? ('member_historical_entries' as const)
              : input.taskId
                ? ('explicit_task' as const)
                : ('project_tasks' as const),
            active: facts.cumulative.active,
            cancelled: facts.cumulative.cancelled,
            unestimated: facts.cumulative.unestimated,
          },
          reference: {
            memberCount: memberIds.length,
            workdayCount: dayCount,
            standardDailyHours: settings.dailyHours.toFixed(2),
            capacityHours: capacity.toFixed(2),
            ratio: capacity.isZero()
              ? null
              : new Prisma.Decimal(facts.interval.totalHours).div(capacity).toFixed(4),
            basis: 'uniform_work_schedule' as const,
          },
          ...(members ? { members } : {}),
          offset: input.offset,
          limit: input.limit,
        };
      }),
    );
  }
  private workdays(start: string, end: string, days: number[]): number {
    const from = calendarDate(start),
      length = Math.floor((calendarDate(end).getTime() - from.getTime()) / 86400000) + 1;
    const unique = new Set(days);
    let count = Math.floor(length / 7) * unique.size;
    for (let i = 0; i < length % 7; i++)
      if (unique.has(((from.getUTCDay() + i + 6) % 7) + 1)) count++;
    return count;
  }

  private async referenceMembers(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    start: string,
    end: string,
    timezone: string,
    userId?: string,
  ): Promise<{ ids: string[]; entryMemberCount: number }> {
    if (userId) return { ids: [userId], entryMemberCount: 0 };
    const nextDate = calendarDate(end);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const startAt = fromZonedTime(start + 'T00:00:00', timezone),
      endAt = fromZonedTime(day(nextDate) + 'T00:00:00', timezone);
    const rows = z.array(z.object({ userId: z.string(), hasEntries: integer })).parse(
      await tx.$queryRaw`
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ userId,MAX(hasEntries) AS hasEntries FROM (
        SELECT user_id AS userId,0 AS hasEntries FROM project_member_periods WHERE tenant_id=${tenantId} AND project_id=${projectId} AND joined_at<${endAt} AND (left_at IS NULL OR left_at>${startAt})
        UNION ALL SELECT candidates.user_id,1 FROM
          (SELECT DISTINCT user_id FROM time_entries FORCE INDEX (idx_te_project_user_date) WHERE tenant_id=${tenantId} AND project_id=${projectId}) candidates
          WHERE 1=(SELECT 1 FROM time_entries e FORCE INDEX (idx_te_project_user_date) WHERE e.tenant_id=${tenantId} AND e.project_id=${projectId} AND e.user_id=candidates.user_id AND e.work_date>=${calendarDate(start)} AND e.work_date<=${calendarDate(end)} LIMIT 1)
      ) members GROUP BY userId`,
    );
    return {
      ids: rows.map((row) => row.userId),
      entryMemberCount: rows.filter((row) => row.hasEntries > 0).length,
    };
  }
  private async myTimeScope(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    input: MyTimeQuery,
  ) {
    await this.access.tenant(actor, tenantId, { tx, protect: false });
    const range = this.range(input.startDate, input.endDate),
      length = (range.lte.getTime() - range.gte.getTime()) / 86400000 + 1;
    if (length > 7)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'my-time accepts at most 7 calendar days.',
      );
    if (input.projectId) await this.access.project(actor, tenantId, input.projectId, { tx });
    const where = Prisma.sql`e.tenant_id=${tenantId} AND e.user_id=${actor.userId} AND e.work_date>=${range.gte} AND e.work_date<=${range.lte} AND pm.tenant_id=${tenantId} AND pm.user_id=${actor.userId} AND pm.status='active' ${input.projectId ? Prisma.sql`AND e.project_id=${input.projectId}` : Prisma.empty}`;
    return { range, length, where };
  }
  async myTimeSummary(actor: Actor, tenantId: string, input: MyTimeQuery) {
    return this.db.$transaction(async (tx) => {
      const { range, length, where } = await this.myTimeScope(tx, actor, tenantId, input);
      const settings = await this.settings(tx, tenantId, false);
      const daily = z
        .array(z.object({ date: z.date(), amount: decimal }))
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.work_date AS date,SUM(e.hours) AS amount FROM time_entries e INNER JOIN project_members pm ON pm.project_id=e.project_id AND pm.user_id=e.user_id WHERE ${where} GROUP BY e.work_date`,
        );
      const dates = Array.from({ length }, (_, index) =>
          day(new Date(range.gte.getTime() + index * 86400000)),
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
      await this.access.tenant(actor, tenantId, { tx, protect: false });
      const settings = await this.settings(tx, tenantId, false),
        range = this.range(input.startDate, input.endDate);
      const length = (range.lte.getTime() - range.gte.getTime()) / 86400000 + 1;
      if (length > 7)
        throw new BusinessError(
          400,
          commonErrorCodes.FIELD_VALIDATION,
          'my-time accepts at most 7 calendar days.',
        );
      if (input.projectId) await this.access.project(actor, tenantId, input.projectId, { tx });
      // The join applies current access to every group, including archived projects.
      const where = Prisma.sql`e.tenant_id=${tenantId} AND e.user_id=${actor.userId} AND e.work_date>=${range.gte} AND e.work_date<=${range.lte} AND pm.tenant_id=${tenantId} AND pm.user_id=${actor.userId} AND pm.status='active' ${input.projectId ? Prisma.sql`AND e.project_id=${input.projectId}` : Prisma.empty}`;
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
        day(new Date(range.gte.getTime() + index * 86400000)),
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
        { length: (range.lte.getTime() - range.gte.getTime()) / 86400000 + 1 },
        (_, index) => day(new Date(range.gte.getTime() + index * 86400000)),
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
