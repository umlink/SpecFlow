import {
  requirementStatus,
  requirementTerminalStatusValues,
  taskExecutionStatus,
  taskExecutionStatusValues,
  taskStatus,
} from '../work-items/work-item-status.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate, todayIn } from '../../common/utils/calendar.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { businessCodeSchema } from '../work-items/business-code.js';
import { defectStatus } from '../defects/defect-status.js';
import { literalSearchQuery } from './literal-search-query.js';
import type { SearchPosition } from './literal-search-query.js';
import { searchTypeSchema } from './dto/workbench-search.dto.js';
import type { MyTasksQuery, SearchQuery } from './dto/workbench-search.dto.js';
const n = z
  .union([z.number(), z.bigint(), z.instanceof(Prisma.Decimal)])
  .transform(Number)
  .pipe(z.number().int().nonnegative());
const taskExecutionSql = Prisma.join(taskExecutionStatusValues);
const requirementTerminalSql = Prisma.join(requirementTerminalStatusValues);
const taskRow = z.object({
  id: z.string(),
  code: businessCodeSchema,
  projectId: z.string(),
  projectName: z.string(),
  title: z.string(),
  status: taskExecutionStatus,
  priority: z.string(),
  dueDate: z.date().nullable(),
  updatedAt: z.date(),
});
const defectRow = z.object({
  id: z.string(),
  code: businessCodeSchema,
  projectId: z.string(),
  projectName: z.string(),
  title: z.string(),
  status: defectStatus,
  severity: z.string(),
  updatedAt: z.date(),
});
const recentRow = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('task'),
    id: z.string(),
    code: businessCodeSchema,
    projectId: z.string(),
    projectName: z.string(),
    title: z.string(),
    status: taskStatus,
    updatedAt: z.date(),
  }),
  z.object({
    type: z.literal('requirement'),
    id: z.string(),
    code: businessCodeSchema,
    projectId: z.string(),
    projectName: z.string(),
    title: z.string(),
    status: requirementStatus,
    updatedAt: z.date(),
  }),
]);
const searchRow = z.object({
  id: z.string(),
  code: businessCodeSchema,
  type: searchTypeSchema,
  projectId: z.string(),
  projectName: z.string(),
  title: z.string(),
  status: z.string(),
  excerpt: z.string(),
  updatedAt: z.date(),
  documentType: z.enum(['task', 'requirement']),
  documentId: z.string(),
});
const day = (date: Date) => date.toISOString().slice(0, 10);
const taskDto = (row: z.infer<typeof taskRow>) => ({
  id: row.id,
  code: row.code,
  project: { id: row.projectId, name: row.projectName },
  title: row.title,
  status: row.status,
  priority: row.priority,
  dueDate: row.dueDate ? day(row.dueDate) : null,
  updatedAt: row.updatedAt.toISOString(),
});
const defectDto = (row: z.infer<typeof defectRow>) => ({
  id: row.id,
  code: row.code,
  project: { id: row.projectId, name: row.projectName },
  title: row.title,
  status: row.status,
  severity: row.severity,
  updatedAt: row.updatedAt.toISOString(),
});
const taskSelect = Prisma.sql`t.id,t.code,t.project_id AS projectId,p.name AS projectName,t.title,t.status,t.priority,t.due_date AS dueDate,t.updated_at AS updatedAt`;
@Injectable()
export class WorkbenchSearchService {
  private ngramTokenSize: number | undefined;
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  private async tokenSize(tx: Prisma.TransactionClient) {
    if (this.ngramTokenSize !== undefined) return this.ngramTokenSize;
    const size =
      z.array(z.object({ size: n })).parse(await tx.$queryRaw`SELECT @@ngram_token_size AS size`)[0]
        ?.size ?? 2;
    this.ngramTokenSize = size;
    return size;
  }
  private currentProjects(actor: Actor, tid: string, activeOnly: boolean): Prisma.Sql {
    return Prisma.sql`p.tenant_id=${tid} ${activeOnly ? Prisma.sql`AND p.status='active'` : Prisma.empty} AND EXISTS(SELECT 1 FROM project_members pm WHERE pm.tenant_id=${tid} AND pm.project_id=p.id AND pm.user_id=${actor.userId} AND pm.status='active')`;
  }
  private async taskGroupFilter(
    tx: Prisma.TransactionClient,
    tid: string,
    group: MyTasksQuery['group'],
  ): Promise<Prisma.Sql> {
    if (!group) return Prisma.empty;
    const settings = await tx.tenantSettings.findUnique({
      where: { tenantId: tid },
      select: { timezone: true },
    });
    if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    const todayDate = calendarDate(todayIn(settings.timezone));
    const last = new Date(todayDate);
    last.setUTCDate(last.getUTCDate() + 7);
    switch (group) {
      case 'overdue':
        return Prisma.sql`AND t.due_date IS NOT NULL AND t.due_date<${todayDate}`;
      case 'today':
        return Prisma.sql`AND t.due_date=${todayDate}`;
      case 'next7Days':
        return Prisma.sql`AND t.due_date>${todayDate} AND t.due_date<=${day(last)}`;
      case 'noDueDate':
        return Prisma.sql`AND t.due_date IS NULL`;
    }
  }
  async myTasks(actor: Actor, tid: string, input: MyTasksQuery) {
    await this.access.tenant(actor, tid);
    if (input.projectId) await this.access.project(actor, tid, input.projectId);
    return this.db.$transaction(async (tx) => {
      const groupFilter = await this.taskGroupFilter(tx, tid, input.group);
      const binding = {
          actorId: actor.userId,
          tenantId: tid,
          projectId: input.projectId ?? null,
          group: input.group ?? null,
        },
        cursor = decodeCursor(input.cursor, binding);
      const where = Prisma.sql`t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND t.assignee_id=${actor.userId} AND t.status IN (${taskExecutionSql}) ${input.projectId ? Prisma.sql`AND t.project_id=${input.projectId}` : Prisma.empty} ${groupFilter}`;
      const rows = z
        .array(taskRow)
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ ${taskSelect} FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where} ${cursor ? Prisma.sql`AND (t.updated_at<${cursor.at} OR (t.updated_at=${cursor.at} AND t.id<${cursor.id}))` : Prisma.empty} ORDER BY t.updated_at DESC,t.id DESC LIMIT ${input.limit + 1}`,
        );
      const total =
        z
          .array(z.object({ n }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS n FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where}`,
          )[0]?.n ?? 0;
      const visible = rows.slice(0, input.limit),
        last = visible.at(-1),
        hasMore = rows.length > input.limit;
      return {
        items: visible.map(taskDto),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
      };
    });
  }
  async workbench(actor: Actor, tid: string) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId: tid },
        select: { timezone: true },
      });
      if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const today = todayIn(settings.timezone),
        todayDate = calendarDate(today),
        last = new Date(todayDate);
      last.setUTCDate(last.getUTCDate() + 7);
      const where = Prisma.sql`t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND t.assignee_id=${actor.userId} AND t.status IN (${taskExecutionSql})`;
      const groups = {
        overdue: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        today: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        next7Days: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        noDueDate: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
      };
      const grouped = z
        .array(
          taskRow.extend({
            groupName: z.enum(['overdue', 'today', 'next7Days', 'noDueDate']),
            count: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ id,code,projectId,projectName,title,status,priority,dueDate,updatedAt,groupName,\`count\` FROM (SELECT x.*,ROW_NUMBER() OVER(PARTITION BY groupName ORDER BY dueDate,updatedAt DESC,id DESC) AS rowNumber,COUNT(*) OVER(PARTITION BY groupName) AS \`count\` FROM (SELECT ${taskSelect},CASE WHEN t.due_date IS NULL THEN 'noDueDate' WHEN t.due_date<${todayDate} THEN 'overdue' WHEN t.due_date=${todayDate} THEN 'today' ELSE 'next7Days' END AS groupName FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where} AND (t.due_date IS NULL OR t.due_date<=${last})) x) ranked WHERE rowNumber<=5 ORDER BY groupName,rowNumber`,
        );
      for (const row of grouped) {
        groups[row.groupName].count = row.count;
        groups[row.groupName].items.push(taskDto(row));
      }
      const allTasksTotal =
        z
          .array(z.object({ n }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS n FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where}`,
          )[0]?.n ?? 0;
      const requirements = z
        .array(
          z.object({
            id: z.string(),
            code: businessCodeSchema,
            projectId: z.string(),
            projectName: z.string(),
            title: z.string(),
            status: requirementStatus,
            updatedAt: z.date(),
            total: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ r.id,r.code,r.project_id AS projectId,p.name AS projectName,r.title,r.status,r.updated_at AS updatedAt,COUNT(*) OVER() AS total FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND r.assignee_id=${actor.userId} AND r.status NOT IN (${requirementTerminalSql}) ORDER BY r.updated_at DESC,r.id DESC LIMIT 5`,
        );
      const recent = z
        .array(
          z.object({
            type: z.enum(['task', 'requirement']),
            id: z.string(),
            code: businessCodeSchema,
            projectId: z.string(),
            projectName: z.string(),
            title: z.string(),
            status: z.union([taskStatus, requirementStatus]),
            updatedAt: z.date(),
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (SELECT 'task' AS type,t.id,t.code,t.project_id AS projectId,p.name AS projectName,t.title,t.status,t.updated_at AS updatedAt FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} UNION ALL SELECT 'requirement',r.id,r.code,r.project_id,p.name,r.title,r.status,r.updated_at FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)}) source ORDER BY updatedAt DESC,id DESC LIMIT 10`,
        );
      const defects = {
        assigned: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        reported: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        readyForRetest: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        reopened: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
      };
      const defectRows = z
        .array(
          defectRow.extend({
            groupName: z.enum(['assigned', 'reported', 'readyForRetest', 'reopened']),
            count: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT id,code,projectId,projectName,title,status,severity,updatedAt,groupName,\`count\` FROM (SELECT x.*,ROW_NUMBER() OVER(PARTITION BY groupName ORDER BY updatedAt DESC,id DESC) AS rowNumber,COUNT(*) OVER(PARTITION BY groupName) AS \`count\` FROM (SELECT d.id,d.code,d.project_id AS projectId,p.name AS projectName,d.title,d.status,d.severity,d.updated_at AS updatedAt,CASE WHEN d.status='ready_for_retest' THEN 'readyForRetest' WHEN d.status='reopened' THEN 'reopened' WHEN d.assignee_id=${actor.userId} THEN 'assigned' ELSE 'reported' END AS groupName FROM defects d INNER JOIN projects p ON p.id=d.project_id WHERE d.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND (d.assignee_id=${actor.userId} OR d.reporter_id=${actor.userId}) AND d.status NOT IN ('closed')) x) ranked WHERE rowNumber<=5 ORDER BY groupName,rowNumber`,
        );
      for (const row of defectRows) {
        defects[row.groupName].count = row.count;
        defects[row.groupName].items.push(defectDto(row));
      }
      return {
        today,
        timezone: settings.timezone,
        allTasksTotal,
        groups,
        requirements: {
          selectionBasis: 'current_assignee' as const,
          total: requirements[0]?.total ?? 0,
          items: requirements.map((row) => ({
            id: row.id,
            code: row.code,
            project: { id: row.projectId, name: row.projectName },
            title: row.title,
            status: row.status,
            updatedAt: row.updatedAt.toISOString(),
          })),
        },
        recent: recent.map((row) => ({
          type: row.type,
          id: row.id,
          code: row.code,
          project: { id: row.projectId, name: row.projectName },
          title: row.title,
          status: row.status,
          updatedAt: row.updatedAt.toISOString(),
        })),
        defects,
      };
    });
  }
  async overview(actor: Actor, tid: string) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId: tid },
        select: { timezone: true },
      });
      if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const today = todayIn(settings.timezone),
        todayDate = calendarDate(today),
        last = new Date(todayDate);
      last.setUTCDate(last.getUTCDate() + 7);
      const where = Prisma.sql`t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND t.assignee_id=${actor.userId} AND t.status IN (${taskExecutionSql})`;
      const groups = {
        overdue: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        today: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        next7Days: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
        noDueDate: { count: 0, items: [] as ReturnType<typeof taskDto>[] },
      };
      const grouped = z
        .array(
          taskRow.extend({
            groupName: z.enum(['overdue', 'today', 'next7Days', 'noDueDate']),
            count: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ id,code,projectId,projectName,title,status,priority,dueDate,updatedAt,groupName,\`count\` FROM (SELECT x.*,ROW_NUMBER() OVER(PARTITION BY groupName ORDER BY dueDate,updatedAt DESC,id DESC) AS rowNumber,COUNT(*) OVER(PARTITION BY groupName) AS \`count\` FROM (SELECT ${taskSelect},CASE WHEN t.due_date IS NULL THEN 'noDueDate' WHEN t.due_date<${todayDate} THEN 'overdue' WHEN t.due_date=${todayDate} THEN 'today' ELSE 'next7Days' END AS groupName FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where} AND (t.due_date IS NULL OR t.due_date<=${last})) x) ranked WHERE rowNumber<=5 ORDER BY groupName,rowNumber`,
        );
      for (const row of grouped) {
        groups[row.groupName].count = row.count;
        groups[row.groupName].items.push(taskDto(row));
      }
      const allTasksTotal =
        z
          .array(z.object({ n }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS n FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE ${where}`,
          )[0]?.n ?? 0;
      return { today, timezone: settings.timezone, allTasksTotal, groups };
    });
  }
  async requirements(actor: Actor, tid: string, offset = 0) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const assignedRequirements = Prisma.sql`FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND r.assignee_id=${actor.userId} AND r.status NOT IN (${requirementTerminalSql})`;
      const rows = z
        .array(
          z.object({
            id: z.string(),
            code: businessCodeSchema,
            projectId: z.string(),
            projectName: z.string(),
            title: z.string(),
            status: requirementStatus,
            updatedAt: z.date(),
            total: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ r.id,r.code,r.project_id AS projectId,p.name AS projectName,r.title,r.status,r.updated_at AS updatedAt,COUNT(*) OVER() AS total ${assignedRequirements} ORDER BY r.updated_at DESC,r.id DESC LIMIT 5 OFFSET ${offset}`,
        );
      let total = rows[0]?.total ?? 0;
      if (offset > 0 && rows.length === 0) {
        const [count] = z
          .array(z.object({ total: n }))
          .parse(
            await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) AS total ${assignedRequirements}`,
          );
        total = count?.total ?? 0;
      }
      return {
        selectionBasis: 'current_assignee' as const,
        total,
        items: rows.map((row) => ({
          id: row.id,
          code: row.code,
          project: { id: row.projectId, name: row.projectName },
          title: row.title,
          status: row.status,
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    });
  }
  async defects(actor: Actor, tid: string, offset = 0) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const defects = {
        assigned: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        reported: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        readyForRetest: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
        reopened: { count: 0, items: [] as ReturnType<typeof defectDto>[] },
      };
      const defectRows = z
        .array(
          defectRow.extend({
            rowNumber: n,
            groupName: z.enum(['assigned', 'reported', 'readyForRetest', 'reopened']),
            count: n,
          }),
        )
        .parse(
          await tx.$queryRaw`SELECT id,code,projectId,projectName,title,status,severity,updatedAt,groupName,rowNumber,\`count\` FROM (SELECT x.*,ROW_NUMBER() OVER(PARTITION BY groupName ORDER BY updatedAt DESC,id DESC) AS rowNumber,COUNT(*) OVER(PARTITION BY groupName) AS \`count\` FROM (SELECT d.id,d.code,d.project_id AS projectId,p.name AS projectName,d.title,d.status,d.severity,d.updated_at AS updatedAt,CASE WHEN d.status='ready_for_retest' THEN 'readyForRetest' WHEN d.status='reopened' THEN 'reopened' WHEN d.assignee_id=${actor.userId} THEN 'assigned' ELSE 'reported' END AS groupName FROM defects d INNER JOIN projects p ON p.id=d.project_id WHERE d.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} AND (d.assignee_id=${actor.userId} OR d.reporter_id=${actor.userId}) AND d.status NOT IN ('closed')) x) ranked WHERE rowNumber=1 OR (rowNumber>${offset} AND rowNumber<=${offset + 5}) ORDER BY groupName,rowNumber`,
        );
      for (const row of defectRows) {
        defects[row.groupName].count = row.count;
        if (row.rowNumber > offset) defects[row.groupName].items.push(defectDto(row));
      }
      return defects;
    });
  }
  async recent(actor: Actor, tid: string) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId: tid },
        select: { timezone: true },
      });
      if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const rows = z
        .array(recentRow)
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ * FROM (SELECT 'task' AS type,t.id,t.code,t.project_id AS projectId,p.name AS projectName,t.title,t.status,t.updated_at AS updatedAt FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} UNION ALL SELECT 'requirement',r.id,r.code,r.project_id,p.name,r.title,r.status,r.updated_at FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)}) source ORDER BY updatedAt DESC,id DESC LIMIT 10`,
        );
      return {
        timezone: settings.timezone,
        recent: rows.map((row) => ({
          type: row.type,
          id: row.id,
          code: row.code,
          project: { id: row.projectId, name: row.projectName },
          title: row.title,
          status: row.status,
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    });
  }
  async recentTasks(actor: Actor, tid: string) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId: tid },
        select: { timezone: true },
      });
      if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const rows = z
        .array(recentRow)
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ 'task' AS type,t.id,t.code,t.project_id AS projectId,p.name AS projectName,t.title,t.status,t.updated_at AS updatedAt FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} ORDER BY t.updated_at DESC,t.id DESC LIMIT 10`,
        );
      return {
        timezone: settings.timezone,
        recent: rows.map((row) => ({
          type: row.type,
          id: row.id,
          code: row.code,
          project: { id: row.projectId, name: row.projectName },
          title: row.title,
          status: row.status,
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    });
  }
  async recentRequirements(actor: Actor, tid: string) {
    await this.access.tenant(actor, tid);
    return this.db.$transaction(async (tx) => {
      const settings = await tx.tenantSettings.findUnique({
        where: { tenantId: tid },
        select: { timezone: true },
      });
      if (!settings) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const rows = z
        .array(recentRow)
        .parse(
          await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ 'requirement' AS type,r.id,r.code,r.project_id AS projectId,p.name AS projectName,r.title,r.status,r.updated_at AS updatedAt FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, true)} ORDER BY r.updated_at DESC,r.id DESC LIMIT 10`,
        );
      return {
        timezone: settings.timezone,
        recent: rows.map((row) => ({
          type: row.type,
          id: row.id,
          code: row.code,
          project: { id: row.projectId, name: row.projectName },
          title: row.title,
          status: row.status,
          updatedAt: row.updatedAt.toISOString(),
        })),
      };
    });
  }
  private fullTextMatchesSql(
    actor: Actor,
    tid: string,
    input: SearchQuery,
    exactCode: boolean,
  ): Prisma.Sql {
    const taskMatch = exactCode
      ? Prisma.sql`t.code=${input.q}`
      : Prisma.sql`MATCH(t.title,t.description_md) AGAINST(${input.q} IN NATURAL LANGUAGE MODE)`;
    const requirementMatch = exactCode
      ? Prisma.sql`r.code=${input.q}`
      : Prisma.sql`MATCH(r.title,r.description_md) AGAINST(${input.q} IN NATURAL LANGUAGE MODE)`;
    const commentMatch = Prisma.sql`MATCH(c.body_md) AGAINST(${input.q} IN NATURAL LANGUAGE MODE)`;
    const branches: Prisma.Sql[] = [];
    if (!input.type || input.type === 'task')
      branches.push(
        Prisma.sql`SELECT t.id,'task' AS type,t.project_id AS projectId,t.updated_at AS updatedAt FROM tasks t INNER JOIN projects p ON p.id=t.project_id WHERE t.tenant_id=${tid} AND ${this.currentProjects(actor, tid, false)} AND ${taskMatch}`,
      );
    if (!input.type || input.type === 'requirement')
      branches.push(
        Prisma.sql`SELECT r.id,'requirement' AS type,r.project_id AS projectId,r.updated_at AS updatedAt FROM requirements r INNER JOIN projects p ON p.id=r.project_id WHERE r.tenant_id=${tid} AND ${this.currentProjects(actor, tid, false)} AND ${requirementMatch}`,
      );
    if (!input.type || input.type === 'comment')
      branches.push(
        Prisma.sql`SELECT c.id,'comment' AS type,c.project_id AS projectId,c.updated_at AS updatedAt FROM comments c INNER JOIN projects p ON p.id=c.project_id LEFT JOIN tasks t ON c.document_type='task' AND t.id=c.document_id AND t.tenant_id=${tid} AND t.project_id=c.project_id LEFT JOIN requirements r ON c.document_type='requirement' AND r.id=c.document_id AND r.tenant_id=${tid} AND r.project_id=c.project_id WHERE c.tenant_id=${tid} AND ${this.currentProjects(actor, tid, false)} AND c.deleted_at IS NULL AND (t.id IS NOT NULL OR r.id IS NOT NULL) AND ${exactCode ? Prisma.sql`FALSE` : commentMatch}`,
      );
    return Prisma.join(branches, ' UNION ALL ');
  }
  private fullTextSearchSql(
    actor: Actor,
    tid: string,
    input: SearchQuery,
    exactCode: boolean,
    cursor: SearchPosition | null,
    includeTotal: boolean,
  ): Prisma.Sql {
    const matches = this.fullTextMatchesSql(actor, tid, input, exactCode);
    const position = cursor
      ? Prisma.sql`WHERE updatedAt<${cursor.at} OR(updatedAt=${cursor.at} AND id<${cursor.id}) OR(updatedAt=${cursor.at} AND id=${cursor.id} AND type>${cursor.type})`
      : Prisma.empty;
    const totals = includeTotal
      ? Prisma.sql`search_total AS(SELECT /*+ NO_MERGE(search_matches) */ COUNT(*) AS total FROM search_matches),`
      : Prisma.empty;
    const payload = includeTotal
      ? Prisma.sql`total.total,payload.* FROM search_total total LEFT JOIN search_payload payload ON TRUE`
      : Prisma.sql`0 AS total,payload.* FROM search_payload payload`;
    return Prisma.sql`WITH search_matches AS(${matches}),${totals}search_page AS(SELECT /*+ NO_MERGE(search_matches) */ id,type,projectId,updatedAt FROM search_matches ${position} ORDER BY updatedAt DESC,id DESC,type LIMIT ${input.limit + 1}),search_payload AS(
    SELECT page.id,t.code,page.type,page.projectId,p.name AS projectName,t.title,t.status,LEFT(COALESCE(t.description_md,''),600) AS excerpt,page.updatedAt,'task' AS documentType,t.id AS documentId FROM search_page page INNER JOIN tasks t ON page.type='task' AND t.id=page.id AND t.tenant_id=${tid} AND t.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tid}
    UNION ALL SELECT page.id,r.code,page.type,page.projectId,p.name,r.title,r.status,LEFT(COALESCE(r.description_md,''),600),page.updatedAt,'requirement',r.id FROM search_page page INNER JOIN requirements r ON page.type='requirement' AND r.id=page.id AND r.tenant_id=${tid} AND r.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tid}
    UNION ALL SELECT page.id,COALESCE(t.code,r.code),page.type,page.projectId,p.name,COALESCE(t.title,r.title),COALESCE(t.status,r.status),LEFT(c.body_md,600),page.updatedAt,c.document_type,c.document_id FROM search_page page INNER JOIN comments c ON page.type='comment' AND c.id=page.id AND c.tenant_id=${tid} AND c.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tid} LEFT JOIN tasks t ON c.document_type='task' AND t.id=c.document_id AND t.tenant_id=${tid} AND t.project_id=c.project_id LEFT JOIN requirements r ON c.document_type='requirement' AND r.id=c.document_id AND r.tenant_id=${tid} AND r.project_id=c.project_id
  ) SELECT /*+ MAX_EXECUTION_TIME(2000) */ ${payload} ORDER BY payload.updatedAt DESC,payload.id DESC,payload.type`;
  }
  async search(actor: Actor, tid: string, input: SearchQuery, includeTotal = true) {
    return runHeavyQuery(tid, () =>
      this.db.$transaction(async (tx) => {
        await this.access.tenant(actor, tid, { tx, protect: false });
        const tokenSize = await this.tokenSize(tx);
        const exactCode = businessCodeSchema.safeParse(input.q).success;
        const fulltext = Array.from(input.q.matchAll(/[\p{L}\p{N}]+/gu)).some(
          (match) => Array.from(match[0]).length >= tokenSize,
        );
        const binding = requestHash({
          actorId: actor.userId,
          tenantId: tid,
          q: input.q,
          type: input.type ?? null,
        });
        let cursor: SearchPosition | null = null;
        if (input.cursor) {
          try {
            const data = z
              .object({
                at: z.iso.datetime(),
                id: z.uuid(),
                type: searchTypeSchema,
                binding: z.string(),
              })
              .parse(JSON.parse(Buffer.from(input.cursor, 'base64url').toString()) as unknown);
            if (data.binding !== binding) throw new Error('Filter mismatch');
            cursor = { ...data, at: new Date(data.at) };
          } catch {
            throw new BusinessError(
              400,
              commonErrorCodes.FIELD_VALIDATION,
              'Invalid search cursor.',
            );
          }
        }
        let rows: z.infer<typeof searchRow>[];
        let total: number;
        if (fulltext || exactCode) {
          const records = z
            .array(z.object({ total: n, id: z.string().nullable() }).passthrough())
            .parse(
              await tx.$queryRaw(
                this.fullTextSearchSql(actor, tid, input, exactCode, cursor, includeTotal),
              ),
            );
          total = records[0]?.total ?? 0;
          rows = records.filter((row) => row.id !== null).map((row) => searchRow.parse(row));
        } else {
          const records = z
            .array(z.object({ total: n, id: z.string().nullable() }).passthrough())
            .parse(
              await tx.$queryRaw(
                literalSearchQuery(actor.userId, tid, input, cursor, includeTotal),
              ),
            );
          total = records[0]?.total ?? 0;
          rows = records.filter((row) => row.id !== null).map((row) => searchRow.parse(row));
        }
        const visible = rows.slice(0, input.limit),
          last = visible.at(-1),
          hasMore = rows.length > input.limit;
        return {
          items: visible.map((row) => ({
            id: row.id,
            code: row.code,
            type: row.type,
            project: { id: row.projectId, name: row.projectName },
            title: row.title,
            status: row.status,
            excerpt: row.excerpt
              .replace(/<[^>]*>/g, '')
              .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
              .replace(/[`#*_~]/g, '')
              .replace(/\s+/g, ' ')
              .slice(0, 300),
            updatedAt: row.updatedAt.toISOString(),
            documentType: row.documentType,
            documentId: row.documentId,
          })),
          total,
          pageInfo: {
            hasMore,
            nextCursor:
              hasMore && last
                ? Buffer.from(
                    JSON.stringify({
                      binding,
                      at: last.updatedAt.toISOString(),
                      id: last.id,
                      type: last.type,
                    }),
                  ).toString('base64url')
                : null,
          },
          mode: exactCode
            ? ('code' as const)
            : fulltext
              ? ('fulltext' as const)
              : ('like' as const),
          ngramTokenSize: tokenSize,
        };
      }),
    );
  }
}
