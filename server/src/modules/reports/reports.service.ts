import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { WeeklyReports } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { InsightsService } from '../insights/insights.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { reportProgress, reportTime } from './report-facts.js';
import { reportResponseSchema, reportStatsSchema, reportSummarySchema } from './dto/reports.dto.js';
import type { reportGenerateBody, reportListQuery } from './dto/reports.dto.js';

type ReportWithUser = WeeklyReports & { generatedByRelation: { id: string; displayName: string } };
export type ReportStats = z.infer<typeof reportStatsSchema>;
@Injectable()
export class ReportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly insights: InsightsService,
    private readonly notifications: NotificationsService,
  ) {}

  private view(row: ReportWithUser, detail: boolean) {
    const stats = reportStatsSchema.parse(row.statsJson);
    const summary = {
      id: row.id,
      periodStart: row.periodStart.toISOString().slice(0, 10),
      periodEnd: row.periodEnd.toISOString().slice(0, 10),
      generatedAt: row.generatedAt.toISOString(),
      generatedBy: row.generatedByRelation,
      providerName: row.providerName,
      model: row.model,
      timezone: stats.timezone,
      needsHumanReview: true as const,
    };
    return detail
      ? reportResponseSchema.parse({ ...summary, contentMd: row.contentMd, stats })
      : summary;
  }
  async facts(
    actor: Actor,
    tenantId: string,
    projectId: string,
    period: z.infer<typeof reportGenerateBody>,
  ) {
    return runHeavyQuery(tenantId, () =>
      this.db.$transaction(async (tx) => {
        await this.access.project(actor, tenantId, projectId, { tx, write: true });
        const settings = await tx.tenantSettings.findUniqueOrThrow({ where: { tenantId } });
        if (period.periodEnd > todayIn(settings.timezone))
          throw new BusinessError(
            400,
            commonErrorCodes.FIELD_VALIDATION,
            'Future report periods are not allowed.',
          );
        const project = await tx.projects.findFirstOrThrow({
          where: { id: projectId, tenantId },
          select: { name: true, description: true },
        });
        const statsAsOf = new Date(),
          start = fromZonedTime(period.periodStart + 'T00:00:00', settings.timezone),
          next = calendarDate(period.periodEnd);
        next.setUTCDate(next.getUTCDate() + 1);
        const endExclusive = fromZonedTime(
          next.toISOString().slice(0, 10) + 'T00:00:00',
          settings.timezone,
        );
        const tasks = await reportProgress(tx, tenantId, projectId, 'task', {
          start,
          endExclusive,
          statsAsOf,
        });
        const requirements = await reportProgress(tx, tenantId, projectId, 'requirement', {
          start,
          endExclusive,
          statsAsOf,
        });
        const time = await reportTime(tx, tenantId, projectId, { ...period, statsAsOf });
        const risk = await this.insights.riskSnapshotInTransaction(tx, tenantId, projectId, 1000);
        if (risk.pageInfo.hasMore)
          throw new BusinessError(
            400,
            'AI_INPUT_TOO_LARGE',
            'Too many risk items for a complete report.',
          );
        const stats = reportStatsSchema.parse({
          schemaVersion: 1,
          timezone: settings.timezone,
          statsAsOf: statsAsOf.toISOString(),
          ...period,
          periodEndExclusiveAt: endExclusive.toISOString(),
          titleBasis: 'current_at_generation',
          progress: { tasks, requirements },
          time,
          risks: {
            dataAsOf: statsAsOf.toISOString(),
            basis: 'current_at_generation',
            total: risk.total,
            counts: risk.counts,
            items: risk.items
              .filter((item) => item.type !== 'overload')
              .map((item) => ({ ...item, assignee: null })),
            thresholds: risk.thresholds,
            overloadDetails: 'omitted_member_dimension',
          },
          timeAggregationSent: settings.allowTimeAggregationExternal,
        });
        const reportable =
          tasks.completedCount +
            tasks.reopenedCount +
            tasks.inProgressCount +
            tasks.blockedCount +
            tasks.insufficientHistoryCount +
            requirements.completedCount +
            requirements.reopenedCount +
            requirements.inProgressCount +
            requirements.insufficientHistoryCount +
            risk.total >
            0 || new Prisma.Decimal(time.interval.totalHours).greaterThan(0);
        return { stats, project, reportable };
      }),
    );
  }
  async createInTransaction(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: {
      periodStart: string;
      periodEnd: string;
      contentMd: string;
      stats: ReportStats;
      aiRequestId: string;
      providerName: string | null;
      model: string;
      generatedAt: Date;
    },
  ) {
    await this.access.project(actor, tenantId, projectId, { tx, write: true });
    const row = await tx.weeklyReports.create({
      data: {
        id: newId(),
        tenantId,
        projectId,
        periodStart: calendarDate(input.periodStart),
        periodEnd: calendarDate(input.periodEnd),
        contentMd: input.contentMd,
        statsJson: input.stats,
        aiRequestId: input.aiRequestId,
        providerName: input.providerName,
        model: input.model,
        generatedBy: actor.userId,
        generatedAt: input.generatedAt,
      },
    });
    await this.notifications.emit(tx, {
      eventId: 'weekly_report.' + row.id,
      tenantId,
      projectId,
      type: 'weekly_report',
      documentType: 'weekly_report',
      documentId: row.id,
      title: '项目周报 ' + input.periodStart + ' 至 ' + input.periodEnd,
      actorId: actor.userId,
      recipientIds: [actor.userId],
    });
    await writeAudit(tx, {
      tenantId,
      actorUserId: actor.userId,
      action: 'weekly_report.create',
      objectType: 'weekly_report',
      objectId: row.id,
    });
    return row.id;
  }
  async list(
    actor: Actor,
    tenantId: string,
    projectId: string,
    query: z.infer<typeof reportListQuery>,
  ) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const binding = {
          tenantId,
          projectId,
          resource: 'weekly-reports',
          sort: 'generatedAt_desc_id_desc',
        },
        cursor = decodeCursor(query.cursor, binding),
        where = { tenantId, projectId };
      const rows = z
        .array(
          z.object({
            id: z.string(),
            periodStart: z.date(),
            periodEnd: z.date(),
            generatedAt: z.date(),
            generatedById: z.string(),
            displayName: z.string(),
            providerName: z.string().nullable(),
            model: z.string().nullable(),
            timezone: z.string(),
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT w.id,w.period_start AS periodStart,w.period_end AS periodEnd,w.generated_at AS generatedAt,w.generated_by AS generatedById,u.display_name AS displayName,w.provider_name AS providerName,w.model,JSON_UNQUOTE(JSON_EXTRACT(w.stats_json,'$.timezone')) AS timezone FROM weekly_reports w INNER JOIN users u ON u.id=w.generated_by WHERE w.tenant_id=${tenantId} AND w.project_id=${projectId} ${cursor ? Prisma.sql`AND (w.generated_at<${cursor.at} OR (w.generated_at=${cursor.at} AND w.id<${cursor.id}))` : Prisma.empty} ORDER BY w.generated_at DESC,w.id DESC LIMIT ${query.limit + 1}`,
        );
      const total = await tx.weeklyReports.count({ where }),
        items = rows.slice(0, query.limit),
        last = items.at(-1),
        hasMore = rows.length > query.limit;
      return {
        items: items.map((row) =>
          reportSummarySchema.parse({
            id: row.id,
            periodStart: row.periodStart.toISOString().slice(0, 10),
            periodEnd: row.periodEnd.toISOString().slice(0, 10),
            generatedAt: row.generatedAt.toISOString(),
            generatedBy: { id: row.generatedById, displayName: row.displayName },
            providerName: row.providerName,
            model: row.model,
            timezone: row.timezone,
            needsHumanReview: true,
          }),
        ),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.generatedAt, id: last.id }, binding) : null,
        },
      };
    });
  }
  async get(actor: Actor, tenantId: string, projectId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const row = await tx.weeklyReports.findFirst({
        where: { id, tenantId, projectId },
        include: { generatedByRelation: { select: { id: true, displayName: true } } },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return this.view(row, true);
    });
  }
  async remove(actor: Actor, tenantId: string, projectId: string, id: string, key: string) {
    await this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, write: true });
      await idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'weekly-report.delete',
          key,
          method: 'DELETE',
          path: `/tenants/${tenantId}/projects/${projectId}/weekly-reports/${id}`,
          body: {},
        },
        z.object({ deleted: z.literal(true) }),
        async () => {
          await tx.$queryRaw`SELECT id FROM weekly_reports WHERE id=${id} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`;
          const row = await tx.weeklyReports.findFirst({ where: { id, tenantId, projectId } });
          if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (
            row.generatedBy !== actor.userId &&
            scope.project.leaderId !== actor.userId &&
            !['owner', 'admin'].includes(scope.member.role)
          )
            throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
          await tx.weeklyReports.delete({ where: { id } });
          await tx.notifications.updateMany({
            where: { tenantId, projectId, documentType: 'weekly_report', documentId: id },
            data: { sourceDeletedAt: new Date(), titleSnapshot: null, bodySnapshot: null },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'weekly_report.delete',
            objectType: 'weekly_report',
            objectId: id,
          });
          return { deleted: true as const };
        },
      );
    });
  }
}
