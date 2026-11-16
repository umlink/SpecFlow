import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { newId } from '../../common/utils/id.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { notificationEventSchema, notificationTypeSchema } from './notification-event.js';
import type { NotificationEvent, NotificationType } from './notification-event.js';
import { taskTerminalStatusValues } from '../work-items/work-item-status.js';
import type { ProjectContext } from '../access/access.service.js';

function notificationData(
  event: NotificationEvent,
  userId: string,
  type: NotificationType,
): Prisma.NotificationsCreateManyInput {
  return {
    id: newId(),
    tenantId: event.tenantId,
    projectId: event.projectId,
    userId,
    type,
    actorId: event.actorId,
    documentType: event.documentType,
    documentId: event.documentId,
    titleSnapshot: event.title,
    bodySnapshot: event.body ?? null,
    dedupeKey: requestHash({
      eventId: event.eventId,
      projectId: event.projectId,
      documentType: event.documentType,
      documentId: event.documentId,
    }),
  };
}

const preferenceFlag = z
  .union([z.boolean(), z.literal(0), z.literal(1), z.literal(0n), z.literal(1n)])
  .transform((value) => value === true || value === 1 || value === 1n);

@Injectable()
export class NotificationsService {
  /** Caller holds this active scope and the updated task row until the SAME transaction commits. */
  async emitTaskAssignment(
    tx: Prisma.TransactionClient,
    scope: ProjectContext,
    input: {
      taskId: string;
      taskVersion: number;
      title: string;
      actorId: string;
      previousAssigneeId: string | null;
      assigneeId: string | null;
    },
  ): Promise<number> {
    if (scope.tenant.status !== 'active' || scope.project.status !== 'active') return 0;
    const event = notificationEventSchema.parse({
      eventId: `task.assignment.${input.taskId}.${input.taskVersion}`,
      tenantId: scope.tenant.id,
      projectId: scope.project.id,
      type: 'task_assigned',
      documentType: 'task',
      documentId: input.taskId,
      title: input.title,
      actorId: input.actorId,
      recipientIds: [input.previousAssigneeId, input.assigneeId].filter((id) => id !== null),
    });
    const candidates = [...new Set(event.recipientIds)].filter((id) => id !== event.actorId).sort();
    if (!candidates.length) return 0;
    // This current locking read retains membership, account and preference protection.
    // Source existence and scope are already protected by the owning task update.
    const receivers = z
      .array(
        z.object({
          userId: z.string(),
          enabled: preferenceFlag.nullable(),
          defaultEnabled: z
            .enum(['true', 'false'])
            .nullable()
            .transform((value) => (value === null ? null : value === 'true')),
        }),
      )
      .parse(
        await tx.$queryRaw`
      SELECT pm.user_id AS userId,pref.enabled,
        JSON_UNQUOTE(JSON_EXTRACT(settings.notification_defaults,'$.task_assigned')) AS defaultEnabled
      FROM project_members pm
      INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id
      INNER JOIN users u ON u.id=pm.user_id
      LEFT JOIN tenant_settings settings ON settings.tenant_id=pm.tenant_id
      LEFT JOIN notification_preferences pref ON pref.tenant_id=pm.tenant_id AND pref.user_id=pm.user_id AND pref.type='task_assigned'
      WHERE pm.tenant_id=${event.tenantId} AND pm.project_id=${event.projectId}
        AND pm.status='active' AND tm.status='active' AND u.status='active'
        AND pm.user_id IN (${Prisma.join(candidates)})
      ORDER BY pm.user_id FOR SHARE
    `,
      );
    const data = receivers
      .filter((row) => row.enabled ?? row.defaultEnabled ?? true)
      .map((row) => notificationData(event, row.userId, 'task_assigned'));
    if (!data.length) return 0;
    return (await tx.notifications.createMany({ data, skipDuplicates: true })).count;
  }
  // The caller supplies a REAL successful business event and its complete receiver
  // matrix, inside the same transaction as the source change. Never emit on click.
  async emit(tx: Prisma.TransactionClient, input: NotificationEvent): Promise<number> {
    const event = notificationEventSchema.parse(input);
    const candidates = new Set([...event.recipientIds, ...(event.mentionIds ?? [])]);
    if (event.actorId) candidates.delete(event.actorId);
    if (!candidates.size) return 0;
    const [tenant] = z
      .array(z.object({ status: z.string() }))
      .parse(await tx.$queryRaw`SELECT status FROM tenants WHERE id=${event.tenantId} FOR SHARE`);
    if (tenant?.status !== 'active') return 0;
    const [project] = z
      .array(z.object({ status: z.string() }))
      .parse(
        await tx.$queryRaw`SELECT status FROM projects WHERE id=${event.projectId} AND tenant_id=${event.tenantId} FOR SHARE`,
      );
    if (project?.status !== 'active') return 0;
    if (event.documentType === 'requirement') {
      if (
        !(await tx.requirements.findFirst({
          where: { id: event.documentId, tenantId: event.tenantId, projectId: event.projectId },
          select: { id: true },
        }))
      )
        return 0;
    } else if (event.documentType === 'task') {
      const task = await tx.tasks.findFirst({
        where: { id: event.documentId, tenantId: event.tenantId, projectId: event.projectId },
        select: { assigneeId: true, status: true },
      });
      if (!task) return 0;
      if (event.type === 'due_reminder') {
        if (taskTerminalStatusValues.some((status) => status === task.status) || !task.assigneeId)
          return 0;
        for (const id of candidates) if (id !== task.assigneeId) candidates.delete(id);
      }
    } else if (event.documentType === 'comment') {
      if (
        !(await tx.comments.findFirst({
          where: {
            id: event.documentId,
            tenantId: event.tenantId,
            projectId: event.projectId,
            deletedAt: null,
          },
          select: { id: true },
        }))
      )
        return 0;
    } else if (event.documentType === 'defect') {
      if (
        !(await tx.defects.findFirst({
          where: { id: event.documentId, tenantId: event.tenantId, projectId: event.projectId },
          select: { id: true },
        }))
      )
        return 0;
    }
    if (!candidates.size) return 0;
    // Current locking read: do not reuse an earlier RR snapshot for receivers.
    // Owning use case already protects its tenant/project; removals take the same
    // scope rows exclusively, so they cannot slip through final source commit.
    const receivers = z.array(z.object({ userId: z.string() })).parse(
      await tx.$queryRaw`
      SELECT pm.user_id AS userId FROM project_members pm
      INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id
      INNER JOIN users u ON u.id=pm.user_id
      WHERE pm.tenant_id=${event.tenantId} AND pm.project_id=${event.projectId}
        AND pm.status='active' AND tm.status='active' AND u.status='active'
        AND pm.user_id IN (${Prisma.join([...candidates].sort())})
      ORDER BY pm.user_id FOR SHARE
    `,
    );
    if (!receivers.length) return 0;
    const [settings] = z
      .array(z.object({ defaults: z.unknown() }))
      .parse(
        await tx.$queryRaw`SELECT notification_defaults AS defaults FROM tenant_settings WHERE tenant_id=${event.tenantId} FOR SHARE`,
      );
    const defaults = z
      .partialRecord(notificationTypeSchema, z.boolean())
      .parse(settings?.defaults ?? {});
    const preferences = z
      .array(
        z.object({ userId: z.string(), type: notificationTypeSchema, enabled: preferenceFlag }),
      )
      .parse(
        await tx.$queryRaw`SELECT user_id AS userId,type,enabled FROM notification_preferences WHERE tenant_id=${event.tenantId} AND user_id IN (${Prisma.join(receivers.map((row) => row.userId))}) FOR SHARE`,
      );
    const mentions = new Set(event.mentionIds ?? []);
    const data: Prisma.NotificationsCreateManyInput[] = [];
    for (const { userId } of receivers) {
      const type: NotificationType =
        event.type === 'comment' && mentions.has(userId) ? 'mention' : event.type;
      const personal = preferences.find((pref) => pref.userId === userId && pref.type === type);
      if (!(personal?.enabled ?? defaults[type] ?? true)) continue;
      data.push(notificationData(event, userId, type));
    }
    if (!data.length) return 0;
    return (await tx.notifications.createMany({ data, skipDuplicates: true })).count;
  }
}
