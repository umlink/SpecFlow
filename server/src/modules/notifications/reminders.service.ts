import { Injectable, Logger } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { newId } from '../../common/utils/id.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { JobsScheduler } from '../jobs/jobs.scheduler.js';
import { jobHandler } from '../jobs/job-handler.js';
import type { JobCommit } from '../jobs/job-handler.js';
import { NotificationsService } from './notifications.service.js';
import { reminderDue } from './reminder-time.js';
import { taskExecutionStatusValues } from '../work-items/work-item-status.js';

const BATCH = 200;
const cursorSchema = z
  .object({ tenantId: z.uuid(), projectId: z.uuid(), taskId: z.uuid() })
  .strict();
const taskPayloadSchema = z
  .object({
    kind: z.literal('task'),
    tenantId: z.uuid(),
    projectId: z.uuid(),
    taskId: z.uuid(),
    assigneeId: z.uuid(),
    dueDate: z.iso.date(),
  })
  .strict();
const scanPayloadSchema = z
  .object({ kind: z.literal('scan'), at: z.iso.datetime(), cursor: cursorSchema.nullable() })
  .strict();
const reminderPayloadSchema = z.discriminatedUnion('kind', [taskPayloadSchema, scanPayloadSchema]);
const retentionPayloadSchema = z
  .object({
    before: z.iso.datetime(),
    round: z.string().max(64),
    page: z.number().int().nonnegative(),
  })
  .strict();
export type DueReminderPayload = z.infer<typeof taskPayloadSchema>;
type Sql = Prisma.TransactionClient;
const eligibleSchema = z.array(z.object({ id: z.string() }));
const taskRowSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  projectId: z.string(),
  assigneeId: z.string().nullable(),
  dueDate: z.date().nullable(),
  status: z.string(),
  title: z.string(),
});
const candidateSchema = z.object({
  tenantId: z.string(),
  projectId: z.string(),
  taskId: z.string(),
  assigneeId: z.string(),
  dueDate: z.date(),
  timezone: z.string(),
});

@Injectable()
export class RemindersService implements OnModuleInit {
  private readonly logger = new Logger(RemindersService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly scheduler: JobsScheduler,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    this.scheduler.register('due_reminder', this.handler());
    this.scheduler.register('job_retention_cleanup', this.retentionHandler());
  }

  @Interval('notification-minute-scans', 60_000)
  async tick() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    try {
      await this.enqueue(new Date());
    } catch {
      this.logger.warn({ event: 'reminder_enqueue_failed' });
    }
  }

  async enqueue(now: Date) {
    const at = new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString();
    const day = at.slice(0, 10);
    // All replicas race on unique dedupe keys. No process-local scanner cursor.
    await dbTransaction(this.db, (tx) =>
      tx.jobs.createMany({
        skipDuplicates: true,
        data: [
          {
            id: newId(),
            type: 'due_reminder',
            payloadJson: { kind: 'scan', at, cursor: null },
            status: 'pending',
            runAt: now,
            dedupeKey: 'reminders.scan.' + at,
          },
          {
            id: newId(),
            type: 'job_retention_cleanup',
            payloadJson: {
              before: new Date(now.getTime() - 7 * 86400000).toISOString(),
              round: day,
              page: 0,
            },
            status: 'pending',
            runAt: now,
            dedupeKey: 'jobs.retention.' + day + '.0',
          },
        ],
      }),
    );
  }

  private async scan(tx: Sql, payload: z.infer<typeof scanPayloadSchema>) {
    const date = new Date(payload.at),
      from = new Date(date),
      until = new Date(date);
    from.setUTCDate(from.getUTCDate() - 2);
    until.setUTCDate(until.getUTCDate() + 2);
    const cursor = payload.cursor;
    const rows = z.array(candidateSchema).parse(
      await tx.$queryRaw`
      SELECT /*+ MAX_EXECUTION_TIME(1500) */ ten.id AS tenantId,p.id AS projectId,t.id AS taskId,
        t.assignee_id AS assigneeId,t.due_date AS dueDate,COALESCE(s.timezone,'Asia/Shanghai') AS timezone
      FROM tenants ten STRAIGHT_JOIN projects p ON p.tenant_id=ten.id AND p.status='active'
      STRAIGHT_JOIN tasks t FORCE INDEX(idx_tasks_project_due) ON t.tenant_id=ten.id AND t.project_id=p.id
        AND t.due_date>=${from.toISOString().slice(0, 10)} AND t.due_date<=${until.toISOString().slice(0, 10)}
      LEFT JOIN tenant_settings s ON s.tenant_id=ten.id
      WHERE ten.status='active' AND t.status IN (${Prisma.join(taskExecutionStatusValues)}) AND t.assignee_id IS NOT NULL
      ${cursor ? Prisma.sql`AND (ten.id>${cursor.tenantId} OR (ten.id=${cursor.tenantId} AND p.id>${cursor.projectId}) OR (ten.id=${cursor.tenantId} AND p.id=${cursor.projectId} AND t.id>${cursor.taskId}))` : Prisma.empty}
      ORDER BY ten.id,p.id,t.id LIMIT ${BATCH}`,
    );
    const jobs: Prisma.JobsCreateManyInput[] = [];
    for (const row of rows) {
      const dueDate = row.dueDate.toISOString().slice(0, 10);
      if (!reminderDue(dueDate, row.timezone, date)) continue;
      const task: DueReminderPayload = {
        kind: 'task',
        tenantId: row.tenantId,
        projectId: row.projectId,
        taskId: row.taskId,
        assigneeId: row.assigneeId,
        dueDate,
      };
      jobs.push({
        id: newId(),
        type: 'due_reminder',
        payloadJson: task,
        status: 'pending',
        runAt: new Date(),
        dedupeKey: 'reminder.' + requestHash(task),
      });
    }
    const last = rows.at(-1);
    if (rows.length === BATCH && last) {
      const position = { tenantId: last.tenantId, projectId: last.projectId, taskId: last.taskId };
      jobs.push({
        id: newId(),
        type: 'due_reminder',
        payloadJson: { ...payload, cursor: position },
        status: 'pending',
        runAt: new Date(),
        dedupeKey: 'reminders.scan.' + payload.at + '.' + requestHash(position),
      });
    }
    if (jobs.length) await tx.jobs.createMany({ skipDuplicates: true, data: jobs });
  }

  // Backend execution only. The caller supplies the final JobsService transaction;
  // tests can supply a fixed instant to prove zero/24h and DST boundaries.
  async commitDue(tx: Sql, payload: DueReminderPayload, now = new Date()): Promise<void> {
    const account = eligibleSchema.parse(
      await tx.$queryRaw`SELECT id FROM users WHERE id=${payload.assigneeId} AND status='active' FOR SHARE`,
    );
    if (!account.length) return;
    if (
      !eligibleSchema.parse(
        await tx.$queryRaw`SELECT id FROM tenants WHERE id=${payload.tenantId} AND status='active' FOR SHARE`,
      ).length
    )
      return;
    const [settings] = z
      .array(z.object({ timezone: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT timezone FROM tenant_settings WHERE tenant_id=${payload.tenantId} FOR SHARE`,
      );
    if (
      !eligibleSchema.parse(
        await tx.$queryRaw`SELECT id FROM tenant_members WHERE tenant_id=${payload.tenantId} AND user_id=${payload.assigneeId} AND status='active' FOR SHARE`,
      ).length
    )
      return;
    if (
      !eligibleSchema.parse(
        await tx.$queryRaw`SELECT id FROM projects WHERE id=${payload.projectId} AND tenant_id=${payload.tenantId} AND status='active' FOR SHARE`,
      ).length
    )
      return;
    if (
      !eligibleSchema.parse(
        await tx.$queryRaw`SELECT id FROM project_members WHERE tenant_id=${payload.tenantId} AND project_id=${payload.projectId} AND user_id=${payload.assigneeId} AND status='active' FOR SHARE`,
      ).length
    )
      return;
    const [task] = z
      .array(taskRowSchema)
      .parse(
        await tx.$queryRaw`SELECT id,tenant_id AS tenantId,project_id AS projectId,assignee_id AS assigneeId,due_date AS dueDate,status,title FROM tasks WHERE id=${payload.taskId} AND tenant_id=${payload.tenantId} AND project_id=${payload.projectId} FOR UPDATE`,
      );
    if (
      !task ||
      task.assigneeId !== payload.assigneeId ||
      task.dueDate?.toISOString().slice(0, 10) !== payload.dueDate ||
      !taskExecutionStatusValues.some((status) => status === task.status) ||
      !reminderDue(payload.dueDate, settings?.timezone ?? 'Asia/Shanghai', now)
    )
      return;
    await this.notifications.emit(tx, {
      eventId: `due:${payload.tenantId}:${payload.taskId}:${payload.assigneeId}:${payload.dueDate}`,
      tenantId: payload.tenantId,
      projectId: payload.projectId,
      type: 'due_reminder',
      documentType: 'task',
      documentId: task.id,
      title: task.title,
      actorId: null,
      recipientIds: [payload.assigneeId],
    });
  }

  handler() {
    return jobHandler({
      payload: reminderPayloadSchema,
      execute: (payload, { signal }) => {
        signal.throwIfAborted();
        const commit: JobCommit = async (tx) => {
          signal.throwIfAborted();
          if (payload.kind === 'scan') await this.scan(tx, payload);
          else await this.commitDue(tx, payload);
        };
        return Promise.resolve(commit);
      },
    });
  }

  retentionHandler() {
    return jobHandler({
      payload: retentionPayloadSchema,
      execute: (payload, { id, signal }) => {
        signal.throwIfAborted();
        const commit: JobCommit = async (tx) => {
          signal.throwIfAborted();
          const before = new Date(
            Math.min(new Date(payload.before).getTime(), Date.now() - 7 * 86400000),
          );
          const rows = eligibleSchema.parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(1500) */ id FROM jobs WHERE status='succeeded' AND updated_at<${before} AND id<>${id} ORDER BY id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`,
          );
          if (rows.length)
            await tx.jobs.deleteMany({
              where: {
                id: { in: rows.map((row) => row.id) },
                status: 'succeeded',
                updatedAt: { lt: before },
              },
            });
          if (rows.length === BATCH)
            await tx.jobs.createMany({
              skipDuplicates: true,
              data: [
                {
                  id: newId(),
                  type: 'job_retention_cleanup',
                  payloadJson: { ...payload, page: payload.page + 1 },
                  status: 'pending',
                  runAt: new Date(),
                  dedupeKey: `jobs.retention.${payload.round}.${payload.page + 1}`,
                },
              ],
            });
        };
        return Promise.resolve(commit);
      },
    });
  }
}
