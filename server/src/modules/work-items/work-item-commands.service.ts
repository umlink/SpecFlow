import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { isProjectManager } from '../access/project-permissions.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { CommentsService } from '../comments/comments.service.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { newId, setEventId } from '../../common/utils/id.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { writeAudit } from '../../common/utils/audit.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { ProjectContext } from '../access/access.service.js';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { taskStateResult } from '../tasks/dto/tasks.dto.js';
import type { Actor } from '../identity/actor.js';
import { openIteration, scopeEvent } from './work-item-policy.js';
import {
  requirementUnfinishedStatusValues,
  requirementTerminalStatusValues,
  taskExecutionStatusValues,
  taskTerminalStatusValues,
} from './work-item-status.js';
import * as dto from './dto/work-item-commands.dto.js';
type Tx = Prisma.TransactionClient;
const executing: readonly string[] = taskExecutionStatusValues;
const unfinishedRequirements: readonly string[] = requirementUnfinishedStatusValues;
const counter = z
  .union([z.number(), z.bigint()])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const rowSchema = z.object({
  id: z.string(),
  version: counter,
  status: z.string(),
  iterationId: z.string().nullable(),
  assigneeId: z.string().nullable(),
  createdBy: z.string(),
  title: z.string(),
  requirementId: z.string().nullable().optional(),
  blockedReason: z.string().nullable().optional(),
  hasCloseSnapshot: z.union([z.boolean(), z.number(), z.bigint()]).transform(Boolean),
});
type Row = z.infer<typeof rowSchema>;
export type LockedTaskState = { row: Row & { updatedAt: Date }; requirement: Row | null };
@Injectable()
export class WorkItemCommandsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly attachments: AttachmentsService,
    private readonly notifications: NotificationsService,
    private readonly comments: CommentsService,
  ) {}
  private async requirement(
    tx: Tx,
    tenantId: string,
    projectId: string,
    id: string,
    exclusive = true,
  ) {
    const [row] = z
      .array(rowSchema.extend({ updatedAt: z.date() }))
      .parse(
        await tx.$queryRaw`SELECT id,version,status,iteration_id AS iterationId,assignee_id AS assigneeId,created_by AS createdBy,title,has_close_snapshot AS hasCloseSnapshot,updated_at AS updatedAt FROM requirements WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} ${exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    return row;
  }
  async lockTaskState(tx: Tx, tenantId: string, projectId: string, id: string) {
    const [hint] = z
      .array(z.object({ requirementId: z.string().nullable() }))
      .parse(
        await tx.$queryRaw`SELECT requirement_id AS requirementId FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id}`,
      );
    let requirement: Row | null = null;
    if (hint?.requirementId)
      requirement = await this.requirement(tx, tenantId, projectId, hint.requirementId, false);
    const [row] = z
      .array(rowSchema.extend({ updatedAt: z.date() }))
      .parse(
        await tx.$queryRaw`SELECT id,version,status,iteration_id AS iterationId,assignee_id AS assigneeId,created_by AS createdBy,title,has_close_snapshot AS hasCloseSnapshot,requirement_id AS requirementId,blocked_reason AS blockedReason,updated_at AS updatedAt FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND id=${id} FOR UPDATE`,
      );
    if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    if ((row.requirementId ?? null) !== (hint?.requirementId ?? null))
      throw new BusinessError(
        409,
        commonErrorCodes.VERSION_CONFLICT,
        'Task requirement changed while acquiring locks.',
      );
    return { row, requirement };
  }
  private async date(tx: Tx, tenantId: string) {
    const settings = await tx.tenantSettings.findUniqueOrThrow({
      where: { tenantId },
      select: { timezone: true },
    });
    return calendarDate(todayIn(settings.timezone));
  }
  private input(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    type: 'requirement' | 'task',
    action: string,
    key: string,
    body: unknown,
  ) {
    return {
      tenantId,
      userId: actor.userId,
      scope: `${type}.${action}`,
      key,
      method: 'POST',
      path: `/tenants/${tenantId}/projects/${projectId}/${type}s/${id}/${action}`,
      body,
    };
  }
  private version(row: Row, version: number) {
    if (row.version !== version) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
  }
  private async notify(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    row: Row,
    type: 'requirement' | 'task',
    version: number,
    scope: ProjectContext,
  ) {
    await this.notifications.emit(
      tx,
      {
        eventId: `${type}.status.${row.id}.${version}`,
        tenantId,
        projectId,
        type: 'status_changed',
        documentType: type,
        documentId: row.id,
        title: row.title,
        actorId: actor.userId,
        recipientIds: [row.createdBy, ...(row.assigneeId ? [row.assigneeId] : [])],
      },
      { scope, documentType: type, documentId: row.id },
    );
  }
  private requirementResult(row: {
    id: string;
    version: number;
    status: string;
    iterationId: string | null;
    updatedAt: Date;
  }) {
    return dto.requirementCommandResult.parse({
      id: row.id,
      version: row.version,
      status: row.status,
      iterationId: row.iterationId,
      updatedAt: row.updatedAt.toISOString(),
    });
  }
  async requirementState(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    action: 'transition' | 'cancel' | 'reopen',
    body:
      | z.infer<typeof dto.requirementTransition>
      | z.infer<typeof dto.cancelBody>
      | z.infer<typeof dto.requirementReopen>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        exclusiveProject: action === 'reopen',
      });
      if (action === 'reopen')
        await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} ORDER BY id FOR UPDATE`;
      const row = await this.requirement(tx, tenantId, projectId, id);
      return idempotent(
        tx,
        {
          ...this.input(actor, tenantId, projectId, id, 'requirement', action, key, body),
          // Old keys contain full details; project them onto the new command contract.
          upgradeReplay: (result) =>
            Promise.resolve(dto.requirementCommandResult.strip().parse(result)),
        },
        dto.requirementCommandResult,
        async () => {
          this.version(row, body.version);
          let target: string,
            iterationId = row.iterationId;
          if (action === 'cancel') {
            dto.cancelBody.parse(body);
            if (row.status === 'cancelled') return this.requirementResult(row);
            target = 'cancelled';
          } else if (action === 'reopen') {
            const input = dto.requirementReopen.parse(body);
            if (
              !requirementTerminalStatusValues.some((status) => status === row.status) ||
              (row.status === 'cancelled' && input.target !== 'draft')
            )
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            target = input.target;
            if (iterationId) {
              const iteration = await tx.iterations.findFirst({
                where: { id: iterationId, tenantId, projectId },
                select: { status: true },
              });
              if (iteration?.status === 'completed') iterationId = null;
            }
          } else {
            const input = dto.requirementTransition.parse(body);
            if (!unfinishedRequirements.includes(row.status))
              throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
            target = input.to;
            if (target === row.status) return this.requirementResult(row);
            if (target === 'done') {
              const groups = await tx.tasks.groupBy({
                by: ['status'],
                where: { tenantId, projectId, requirementId: id },
                _count: true,
              });
              const valid = groups
                  .filter((group) => group.status !== 'cancelled')
                  .reduce((sum, group) => sum + group._count, 0),
                remaining = groups
                  .filter((group) => executing.includes(group.status))
                  .reduce((sum, group) => sum + group._count, 0);
              if ((!valid || remaining > 0) && !input.confirmCompletion)
                throw new BusinessError(409, 'CONFIRMATION_REQUIRED');
            }
          }
          if (target === 'in_progress') {
            if (!iterationId) throw new BusinessError(400, 'REQUIREMENT_NOT_PLANNED');
            await openIteration(tx, tenantId, projectId, iterationId);
          }
          if (action === 'reopen' || iterationId !== row.iterationId) {
            const effectiveDate = await this.date(tx, tenantId);
            if (action === 'reopen')
              await this.alignTasks(tx, actor, tenantId, projectId, id, iterationId, effectiveDate);
            if (iterationId !== row.iterationId)
              await this.requirementScope(
                tx,
                actor,
                tenantId,
                projectId,
                row,
                iterationId,
                effectiveDate,
              );
          }
          const updatedAt = new Date();
          const changed = await tx.requirements.updateMany({
            where: { id, tenantId, projectId, version: row.version },
            data: { status: target, iterationId, version: { increment: 1 }, updatedAt },
          });
          if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          await tx.requirementStatusHistory.createMany({
            data: {
              id: newId(),
              tenantId,
              requirementId: id,
              fromStatus: row.status,
              toStatus: target,
              actorId: actor.userId,
            },
          });
          await this.notify(
            tx,
            actor,
            tenantId,
            projectId,
            row,
            'requirement',
            row.version + 1,
            scope,
          );
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'requirement.' + action,
            objectType: 'requirement',
            objectId: id,
            metadata: { from: row.status, to: target },
          });
          return this.requirementResult({
            ...row,
            status: target,
            iterationId,
            version: row.version + 1,
            updatedAt,
          });
        },
      );
    });
  }
  private async requirementScope(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    row: Row,
    target: string | null,
    effectiveDate: Date,
  ) {
    if (row.iterationId)
      await scopeEvent(tx, {
        tenantId,
        iterationId: row.iterationId,
        objectType: 'requirement',
        objectId: row.id,
        eventType: 'removed',
        actorId: actor.userId,
        effectiveDate,
      });
    if (target)
      await scopeEvent(tx, {
        tenantId,
        iterationId: target,
        objectType: 'requirement',
        objectId: row.id,
        eventType: 'added',
        actorId: actor.userId,
        effectiveDate,
      });
  }
  private async alignTasks(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    target: string | null,
    effectiveDate: Date,
  ) {
    const [locked] = z
      .array(z.object({ count: counter }))
      .length(1)
      .parse(
        await tx.$queryRaw`SELECT COUNT(*) AS count FROM tasks WHERE tenant_id=${tenantId} AND project_id=${projectId} AND requirement_id=${requirementId} AND status IN (${Prisma.join(executing)}) FOR UPDATE`,
      );
    if (!locked?.count) return;
    const filter = Prisma.sql`t.tenant_id=${tenantId} AND t.project_id=${projectId} AND t.requirement_id=${requirementId} AND t.status IN (${Prisma.join(executing)}) AND NOT(t.iteration_id <=> ${target})`;
    await tx.$executeRaw`INSERT INTO iteration_scope_events(id,tenant_id,iteration_id,object_type,task_id,requirement_id,event_type,effective_date,actor_id,metadata,created_at) SELECT ${setEventId(newId(), Prisma.sql`t.id`)},${tenantId},t.iteration_id,'task',t.id,NULL,'removed',${effectiveDate},${actor.userId},JSON_OBJECT('reason','requirement_alignment'),UTC_TIMESTAMP(3) FROM tasks t WHERE ${filter} AND t.iteration_id IS NOT NULL`;
    if (target)
      await tx.$executeRaw`INSERT INTO iteration_scope_events(id,tenant_id,iteration_id,object_type,task_id,requirement_id,event_type,effective_date,actor_id,metadata,created_at) SELECT ${setEventId(newId(), Prisma.sql`t.id`)},${tenantId},${target},'task',t.id,NULL,'added',${effectiveDate},${actor.userId},JSON_OBJECT('reason','requirement_alignment'),UTC_TIMESTAMP(3) FROM tasks t WHERE ${filter}`;
    await tx.$executeRaw`UPDATE tasks t SET iteration_id=${target},version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE ${filter}`;
  }
  async moveRequirement(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    body: z.infer<typeof dto.requirementMove>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
      });
      // Shared project qualification excludes iteration close and relationship rewrites.
      // The requirement lock serializes its task alignment without blocking other requirements.
      const row = await this.requirement(tx, tenantId, projectId, id);
      return idempotent(
        tx,
        {
          ...this.input(actor, tenantId, projectId, id, 'requirement', 'move-iteration', key, body),
          upgradeReplay: (result) =>
            Promise.resolve(dto.requirementCommandResult.strip().parse(result)),
        },
        dto.requirementCommandResult,
        async () => {
          await openIteration(tx, tenantId, projectId, body.iterationId);
          this.version(row, body.version);
          if (!unfinishedRequirements.includes(row.status))
            throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
          if (row.iterationId) await openIteration(tx, tenantId, projectId, row.iterationId);
          if (row.iterationId === body.iterationId) return this.requirementResult(row);
          const effectiveDate = await this.date(tx, tenantId);
          await this.alignTasks(
            tx,
            actor,
            tenantId,
            projectId,
            id,
            body.iterationId,
            effectiveDate,
          );
          await this.requirementScope(
            tx,
            actor,
            tenantId,
            projectId,
            row,
            body.iterationId,
            effectiveDate,
          );
          const updatedAt = new Date();
          const changed = await tx.requirements.updateMany({
            where: { id, tenantId, projectId, version: row.version },
            data: { iterationId: body.iterationId, version: { increment: 1 }, updatedAt },
          });
          if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'requirement.move_iteration',
            objectType: 'requirement',
            objectId: id,
            metadata: { from: row.iterationId, to: body.iterationId },
          });
          return this.requirementResult({
            ...row,
            iterationId: body.iterationId,
            version: row.version + 1,
            updatedAt,
          });
        },
      );
    });
  }
  async taskState(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    action: 'transition' | 'cancel' | 'reopen',
    body:
      | z.infer<typeof dto.taskTransition>
      | z.infer<typeof dto.cancelBody>
      | z.infer<typeof dto.taskReopen>,
    key: string,
  ) {
    return dbTransaction(this.db, async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, {
        tx,
        write: true,
        exclusiveProject: action === 'reopen',
      });
      if (action === 'reopen')
        await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} ORDER BY id FOR UPDATE`;
      const { row, requirement } = await this.lockTaskState(tx, tenantId, projectId, id);
      return idempotent(
        tx,
        {
          ...this.input(actor, tenantId, projectId, id, 'task', action, key, body),
          // Retained keys may contain full task details from the earlier response contract.
          upgradeReplay: (result) => Promise.resolve(taskStateResult.strip().parse(result)),
        },
        taskStateResult,
        async () => {
          return this.taskStateInTransaction(
            tx,
            actor,
            tenantId,
            projectId,
            id,
            { row, requirement },
            action,
            body,
            scope,
          );
        },
      );
    });
  }
  taskStateResult(row: {
    id: string;
    version: number;
    updatedAt: Date | string;
    status: string;
    iterationId: string | null;
    blockedReason?: string | null;
  }) {
    return taskStateResult.parse({
      id: row.id,
      version: row.version,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
      status: row.status,
      iterationId: row.iterationId,
      blockedReason: row.blockedReason ?? null,
    });
  }
  /** Caller must authorize writes and acquire the requirement/task locks in this transaction. */
  async taskStateInTransaction(
    tx: Tx,
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    locked: LockedTaskState,
    action: 'transition' | 'cancel' | 'reopen',
    body:
      | z.infer<typeof dto.taskTransition>
      | z.infer<typeof dto.cancelBody>
      | z.infer<typeof dto.taskReopen>,
    scope: ProjectContext,
  ) {
    const { row, requirement } = locked;
    this.version(row, body.version);
    let target: string,
      iterationId = row.iterationId,
      reason = row.blockedReason ?? null;
    if (action === 'reopen') {
      dto.taskReopen.parse(body);
      if (!taskTerminalStatusValues.some((status) => status === row.status))
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      target = 'todo';
      reason = null;
      if (requirement) {
        iterationId = requirement.iterationId;
        if (iterationId) await openIteration(tx, tenantId, projectId, iterationId);
      } else if (iterationId) {
        const iteration = await tx.iterations.findFirst({
          where: { tenantId, projectId, id: iterationId },
          select: { status: true },
        });
        if (iteration?.status === 'completed') iterationId = null;
      }
    } else {
      if (!executing.includes(row.status))
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      if (action === 'cancel') {
        dto.cancelBody.parse(body);
        target = 'cancelled';
      } else {
        const input = dto.taskTransition.parse(body);
        target = input.to;
        if (
          requirement &&
          requirementTerminalStatusValues.some((status) => status === requirement.status) &&
          requirement.iterationId &&
          !row.iterationId
        )
          throw new BusinessError(
            409,
            commonErrorCodes.STATE_CONFLICT,
            'Reopen the requirement to align the carried-over task.',
          );
        if (target === row.status) return this.taskStateResult(row);
        if (target === 'blocked') {
          if (!input.blockedReason)
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'Blocked reason is required.',
            );
          reason = input.blockedReason;
        }
      }
    }
    const effectiveDate = await this.date(tx, tenantId);
    if (iterationId !== row.iterationId) {
      if (row.iterationId)
        await scopeEvent(tx, {
          tenantId,
          iterationId: row.iterationId,
          objectType: 'task',
          objectId: id,
          eventType: 'removed',
          actorId: actor.userId,
          effectiveDate,
        });
      if (iterationId)
        await scopeEvent(tx, {
          tenantId,
          iterationId,
          objectType: 'task',
          objectId: id,
          eventType: 'added',
          actorId: actor.userId,
          effectiveDate,
        });
    }
    const updatedAt = new Date();
    const changed = await tx.tasks.updateMany({
      where: { id, tenantId, projectId, version: row.version },
      data: {
        status: target,
        iterationId,
        blockedReason: reason,
        version: { increment: 1 },
        updatedAt,
      },
    });
    if (changed.count !== 1) throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
    await tx.taskStatusHistory.createMany({
      data: {
        id: newId(),
        tenantId,
        projectId,
        taskId: id,
        taskVersion: row.version + 1,
        fromStatus: row.status,
        toStatus: target,
        actorId: actor.userId,
        metadata: {
          ...(actor.personalTokenId
            ? { source: 'developer_assistant', connectionTokenId: actor.personalTokenId }
            : {}),
          effectiveDate: effectiveDate.toISOString().slice(0, 10),
          blockedReason: reason,
          fromIterationId: row.iterationId,
          toIterationId: iterationId,
        },
      },
    });
    await this.notify(tx, actor, tenantId, projectId, row, 'task', row.version + 1, scope);
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action: 'task.' + action,
      objectType: 'task',
      objectId: id,
      metadata: {
        from: row.status,
        to: target,
        ...(actor.personalTokenId
          ? { source: 'developer_assistant', connectionTokenId: actor.personalTokenId }
          : {}),
      },
    });
    return this.taskStateResult({
      id,
      version: row.version + 1,
      status: target,
      iterationId,
      blockedReason: reason,
      updatedAt,
    });
  }
  async remove(
    actor: Actor,
    tenantId: string,
    projectId: string,
    id: string,
    type: 'requirement' | 'task',
    version: number,
    key: string,
  ) {
    return dbTransaction(
      this.db,
      async (tx) => {
        const scope = await this.access.project(actor, tenantId, projectId, {
          tx,
          write: true,
          exclusiveProject: true,
        });
        await tx.$queryRaw`SELECT id FROM iterations WHERE tenant_id=${tenantId} AND project_id=${projectId} ORDER BY id FOR UPDATE`;
        const row =
          type === 'requirement'
            ? await this.requirement(tx, tenantId, projectId, id)
            : (await this.lockTaskState(tx, tenantId, projectId, id)).row;
        if (
          row.createdBy !== actor.userId &&
          scope.project.leaderId !== actor.userId &&
          !isProjectManager(actor, scope)
        )
          throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
        return idempotent(
          tx,
          {
            ...this.input(actor, tenantId, projectId, id, type, 'delete', key, { version }),
            method: 'DELETE',
            path: `/tenants/${tenantId}/projects/${projectId}/${type}s/${id}`,
          },
          z.strictObject({}),
          async () => {
            this.version(row, version);
            if (row.hasCloseSnapshot)
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Closed snapshot history must be preserved.',
              );
            if (
              type === 'task' &&
              (await tx.timeEntries.count({ where: { tenantId, projectId, taskId: id } }))
            )
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Task has recorded time.',
              );
            if (
              type === 'task' &&
              (await tx.tasks.count({ where: { tenantId, projectId, parentTaskId: id } }))
            )
              throw new BusinessError(
                409,
                commonErrorCodes.STATE_CONFLICT,
                'Remove child tasks before deleting the parent.',
              );
            if (type === 'requirement') {
              // Test cases are independent records. Source snapshots belong to this
              // requirement and are released with its internal history below.
              if (await tx.testCases.count({ where: { tenantId, projectId, requirementId: id } }))
                throw new BusinessError(
                  409,
                  'REQUIREMENT_HAS_TESTING',
                  'Requirement has test cases.',
                );
            }
            await this.comments.removeForDocument(tx, actor, tenantId, projectId, type, id);
            await this.attachments.removeDocumentReferences(tx, actor, {
              tenantId,
              projectId,
              documentType: type,
              documentId: id,
            });
            if (row.iterationId)
              await scopeEvent(tx, {
                tenantId,
                iterationId: row.iterationId,
                objectType: type,
                objectId: id,
                eventType: 'removed',
                actorId: actor.userId,
                effectiveDate: await this.date(tx, tenantId),
              });
            await tx.notifications.updateMany({
              where: { tenantId, projectId, documentType: type, documentId: id },
              data: { sourceDeletedAt: new Date(), titleSnapshot: null, bodySnapshot: null },
            });
            if (type === 'requirement') {
              await tx.tasks.updateMany({
                where: { tenantId, projectId, requirementId: id },
                data: { requirementId: null, version: { increment: 1 } },
              });
              const snapshots = await tx.requirementSourceSnapshots.findMany({
                where: { tenantId, projectId, requirementId: id },
                select: { id: true },
              });
              const snapshotIds = snapshots.map((snapshot) => snapshot.id);
              await tx.jobs.deleteMany({
                where: {
                  type: 'requirement_change_notification',
                  dedupeKey: { startsWith: `requirement_change:${id}:` },
                },
              });
              await tx.requirementChangeNotificationBuffers.deleteMany({
                where: { tenantId, projectId, requirementId: id },
              });
              await tx.requirementChangeReads.deleteMany({
                where: { tenantId, projectId, requirementId: id },
              });
              await tx.requirementContentChanges.deleteMany({
                where: { tenantId, projectId, requirementId: id },
              });
              await tx.requirements.update({
                where: { id },
                data: { currentSourceSnapshotId: null },
              });
              await this.attachments.removeRequirementSourceSnapshotReferences(
                tx,
                actor,
                tenantId,
                projectId,
                snapshotIds,
              );
              await tx.requirementSourceSnapshots.updateMany({
                where: { id: { in: snapshotIds } },
                data: { parentSourceSnapshotId: null },
              });
              await tx.requirementSourceSnapshots.deleteMany({
                where: { id: { in: snapshotIds } },
              });
              await this.attachments.removeRequirementResourceReferences(
                tx,
                actor,
                tenantId,
                projectId,
                id,
              );
              await tx.requirementPreviewTickets.deleteMany({
                where: { tenantId, projectId, requirementId: id },
              });
              await tx.requirementBusinessModules.deleteMany({
                where: { tenantId, projectId, requirementId: id },
              });
              await tx.requirements.delete({ where: { id, version } });
            } else await tx.tasks.delete({ where: { id, version } });
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: type + '.delete',
              objectType: type,
              objectId: id,
            });
            return {};
          },
        );
      },
      { maxWait: 200, timeout: 10000 },
    );
  }
}
