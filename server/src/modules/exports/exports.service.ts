import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { calendarDate } from '../../common/utils/calendar.js';
import { runHeavyQuery } from '../../common/utils/query-budget.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import {
  taskExportQuery,
  requirementExportQuery,
  timeExportQuery,
  defectExportQuery,
} from './dto/exports.dto.js';
import { xlsxChunks } from './xlsx.js';
import { xmindFile, type XmindCase } from './xmind.js';
import { testCaseStep } from '../testing/dto/testing.dto.js';
import { testCaseExportQuery } from './dto/exports.dto.js';
type TaskQuery = z.infer<typeof taskExportQuery>;
type RequirementQuery = z.infer<typeof requirementExportQuery>;
type TimeQuery = z.infer<typeof timeExportQuery>;
type DefectQuery = z.infer<typeof defectExportQuery>;
export type ExportInput =
  | { kind: 'tasks'; query: TaskQuery }
  | { kind: 'requirements'; query: RequirementQuery }
  | { kind: 'time-entries'; query: TimeQuery }
  | { kind: 'defects'; query: DefectQuery }
  | { kind: 'test-cases'; query: z.infer<typeof testCaseExportQuery> };
type Row = { id: string; cells: (string | number | null)[]; testCase?: XmindCase };
type ExportBatchContext = {
  tx: Prisma.TransactionClient;
  actor: Actor;
  tid: string;
  pid: string;
  after: string | null;
  createdBefore: Date;
  common: Prisma.Sql;
};
function defectPersonFilter(query: DefectQuery, userId: string): Prisma.DefectsWhereInput {
  if (query.personScope === 'assigned_to_me') return { assigneeId: userId };
  if (query.personScope === 'reported_by_me') return { reporterId: userId };
  if (query.personScope !== 'selected' || !query.personIds?.length) return {};
  if (query.personField === 'reporter') return { reporterId: { in: query.personIds } };
  return { assigneeId: { in: query.personIds } };
}
const workRow = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  priority: z.string(),
  assigneeId: z.string().nullable(),
  displayName: z.string().nullable(),
  iterationId: z.string().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
const decimal = z
  .union([z.string(), z.number(), z.instanceof(Prisma.Decimal)])
  .transform((value) => new Prisma.Decimal(value));
const taskRow = workRow.extend({
  requirementId: z.string().nullable(),
  estimate: decimal.nullable(),
  dueDate: z.date().nullable(),
});
const timeRow = z.object({
  id: z.string(),
  taskId: z.string().nullable(),
  userId: z.string(),
  displayName: z.string(),
  workDate: z.date(),
  hours: decimal,
  note: z.string().nullable(),
});
@Injectable()
export class ExportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}
  private fields(q: TaskQuery | RequirementQuery): Prisma.Sql {
    const filters: Prisma.Sql[] = [];
    if (q.code) filters.push(Prisma.sql`AND x.code=${q.code}`);
    if (q.status) filters.push(Prisma.sql`AND x.status=${q.status}`);
    if (q.priority) filters.push(Prisma.sql`AND x.priority=${q.priority}`);
    if (q.unassigned) filters.push(Prisma.sql`AND x.assignee_id IS NULL`);
    else if (q.assigneeId) filters.push(Prisma.sql`AND x.assignee_id=${q.assigneeId}`);
    if (q.unplanned) filters.push(Prisma.sql`AND x.iteration_id IS NULL`);
    else if (q.iterationId) filters.push(Prisma.sql`AND x.iteration_id=${q.iterationId}`);
    return filters.length ? Prisma.join(filters, ' ') : Prisma.empty;
  }
  private async batch(
    actor: Actor,
    tid: string,
    pid: string,
    input: ExportInput,
    after: string | null,
    createdBefore: Date,
  ): Promise<Row[]> {
    const { kind } = input;
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tid, pid, {
        tx,
        ...(kind === 'time-entries' ? { manage: true } : {}),
      });
      const common = Prisma.sql`x.tenant_id=${tid} AND x.project_id=${pid} AND x.created_at<=${createdBefore} ${after ? Prisma.sql`AND x.id>${after}` : Prisma.empty}`;
      const context = { tx, actor, tid, pid, after, createdBefore, common };
      switch (input.kind) {
        case 'test-cases':
          return this.testCaseBatch(context, input.query);
        case 'defects':
          return this.defectBatch(context, input.query);
        case 'time-entries':
          return this.timeBatch(context, input.query);
        case 'tasks':
          return this.taskBatch(context, input.query);
        case 'requirements':
          return this.requirementBatch(context, input.query);
      }
    });
  }
  private workFilters(
    kind: 'tasks' | 'requirements',
    query: TaskQuery | RequirementQuery,
    tid: string,
    pid: string,
  ) {
    const labelTable = kind === 'tasks' ? Prisma.sql`task_labels` : Prisma.sql`requirement_labels`;
    const filters = Prisma.sql`${this.fields(query)} ${query.labelId ? Prisma.sql`AND EXISTS (SELECT 1 FROM ${labelTable} l WHERE l.tenant_id=${tid} AND l.project_id=${pid} AND l.item_id=x.id AND l.label_id=${query.labelId})` : Prisma.empty}`,
      select = Prisma.sql`x.id,x.title,x.status,x.priority,x.assignee_id AS assigneeId,u.display_name AS displayName,x.iteration_id AS iterationId,x.created_at AS createdAt,x.updated_at AS updatedAt`;
    return { filters, select };
  }
  private async testCaseBatch(
    { tx, tid, pid, after, createdBefore }: ExportBatchContext,
    q: z.infer<typeof testCaseExportQuery>,
  ): Promise<Row[]> {
    const requirement = await tx.requirements.findFirst({
      where: { id: q.requirementId, tenantId: tid, projectId: pid },
      select: { code: true, title: true },
    });
    if (!requirement) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const rows = await tx.testCases.findMany({
      where: {
        tenantId: tid,
        projectId: pid,
        requirementId: q.requirementId,
        createdAt: { lte: createdBefore },
        ...(after ? { id: { gt: after } } : {}),
        ...(q.state ? { state: q.state } : {}),
        ...(q.executionStatus ? { executionStatus: q.executionStatus } : {}),
        ...(q.method ? { method: q.method } : {}),
        ...(q.priority ? { priority: q.priority } : {}),
        ...(q.businessModuleId ? { businessModuleId: q.businessModuleId } : {}),
        ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
        ...(q.code ? { code: q.code } : {}),
      },
      orderBy: { id: 'asc' },
      take: q.limit,
      select: {
        id: true,
        code: true,
        title: true,
        businessModuleId: true,
        businessModule: { select: { name: true } },
        assignee: { select: { displayName: true } },
        priority: true,
        method: true,
        state: true,
        executionStatus: true,
        preconditionMd: true,
        stepsJson: true,
        applicabilityMd: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const methods: Record<string, string> = {
      manual: '人工',
      api: '接口',
      browser: '浏览器',
      script: '脚本',
    };
    const statuses: Record<string, string> = {
      pending: '待测试',
      passed: '通过',
      failed: '失败',
    };
    return rows.map((row) => {
      const steps = z.array(testCaseStep).parse(row.stepsJson);
      const cells = [
        row.code,
        row.title,
        requirement.code,
        requirement.title,
        row.businessModule?.name ?? '',
        row.assignee?.displayName ?? '',
        row.priority,
        methods[row.method] ?? row.method,
        row.state === 'active' ? '有效' : '已停用',
        statuses[row.executionStatus] ?? row.executionStatus,
        row.preconditionMd,
        steps.map((step, i) => `${i + 1}. ${step.action}`).join('\n'),
        steps.map((step, i) => `${i + 1}. ${step.expected}`).join('\n'),
        row.applicabilityMd,
        row.createdAt.toISOString(),
        row.updatedAt.toISOString(),
      ];
      if (cells.some((cell) => cell !== null && cell.length > 32767))
        throw new BusinessError(
          413,
          'EXPORT_TOO_LARGE',
          'A test case exceeds the Excel cell text limit.',
        );
      return {
        id: row.id,
        cells,
        testCase: {
          code: row.code,
          title: row.title,
          moduleId: row.businessModuleId,
          moduleName: row.businessModule?.name ?? '未分类',
          priority: row.priority,
          executionStatus: row.executionStatus,
          assignee: row.assignee?.displayName ?? '',
          precondition: row.preconditionMd,
          steps: steps.map((step) => ({ action: step.action, expected: step.expected })),
        },
      };
    });
  }
  private async defectBatch(
    { tx, actor, tid, pid, after, createdBefore }: ExportBatchContext,
    q: DefectQuery,
  ): Promise<Row[]> {
    const query = q;
    const person = defectPersonFilter(query, actor.userId);
    const rows = await tx.defects.findMany({
      where: {
        tenantId: tid,
        projectId: pid,
        createdAt: { lte: createdBefore },
        ...(after ? { id: { gt: after } } : {}),
        ...person,
        ...(query.sourceTestCaseId ? { sourceTestCaseId: query.sourceTestCaseId } : {}),
        ...(query.requirementIds?.length ? { requirementId: { in: query.requirementIds } } : {}),
        ...(query.iterationIds?.length ? { iterationId: { in: query.iterationIds } } : {}),
        ...(query.status?.length ? { status: { in: query.status } } : {}),
        ...(query.resolution?.length ? { resolution: { in: query.resolution } } : {}),
        ...(query.severity?.length ? { severity: { in: query.severity } } : {}),
        ...(query.scene?.length ? { scene: { in: query.scene } } : {}),
        ...(query.priority?.length ? { priority: { in: query.priority } } : {}),
        ...(query.keyword
          ? {
              OR: [{ code: { contains: query.keyword } }, { title: { contains: query.keyword } }],
            }
          : {}),
      },
      orderBy: { id: 'asc' },
      take: query.limit,
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        resolution: true,
        severity: true,
        scene: true,
        priority: true,
        reporterIdRelation: { select: { id: true, displayName: true } },
        assigneeIdRelation: { select: { id: true, displayName: true } },
        requirementIdRelation: { select: { code: true, title: true } },
        iterationIdRelation: { select: { code: true, name: true } },
        requirementCodeSnapshot: true,
        requirementTitleSnapshot: true,
        iterationCodeSnapshot: true,
        iterationNameSnapshot: true,
        sourceCaseCodeSnapshot: true,
        sourceCaseTitleSnapshot: true,
        relatedTaskId: true,
        createdAt: true,
        updatedAt: true,
        fixedAt: true,
        closedAt: true,
        latestCommitSha: true,
        latestPullRequestUrl: true,
        latestCiRunUrl: true,
        descriptionMd: true,
      },
    });
    return rows.map((row) => ({
      id: row.id,
      cells: [
        row.code,
        row.title,
        row.status,
        row.resolution,
        row.severity,
        row.scene === 'online' ? '线上' : '线下',
        row.priority,
        row.reporterIdRelation.id,
        row.reporterIdRelation.displayName,
        row.assigneeIdRelation?.id ?? null,
        row.assigneeIdRelation?.displayName ?? null,
        row.requirementIdRelation?.code ?? row.requirementCodeSnapshot,
        row.requirementIdRelation?.title ?? row.requirementTitleSnapshot,
        row.iterationIdRelation?.code ?? row.iterationCodeSnapshot,
        row.iterationIdRelation?.name ?? row.iterationNameSnapshot,
        row.sourceCaseCodeSnapshot,
        row.sourceCaseTitleSnapshot,
        row.relatedTaskId,
        row.createdAt.toISOString(),
        row.updatedAt.toISOString(),
        row.fixedAt?.toISOString() ?? null,
        row.closedAt?.toISOString() ?? null,
        row.latestCommitSha,
        row.latestPullRequestUrl,
        row.latestCiRunUrl,
        row.descriptionMd,
      ],
    }));
  }
  private async timeBatch({ tx, pid, common }: ExportBatchContext, q: TimeQuery): Promise<Row[]> {
    const query = q;
    if (query.startDate > query.endDate)
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const rows = z
      .array(timeRow)
      .parse(
        await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ x.id,x.task_id AS taskId,x.user_id AS userId,u.display_name AS displayName,x.work_date AS workDate,x.hours,x.note FROM time_entries x INNER JOIN users u ON u.id=x.user_id WHERE ${common} AND x.work_date>=${calendarDate(query.startDate)} AND x.work_date<=${calendarDate(query.endDate)} ${query.nonTask ? Prisma.sql`AND x.task_id IS NULL` : query.taskId ? Prisma.sql`AND x.task_id=${query.taskId}` : Prisma.empty} ${query.userId ? Prisma.sql`AND x.user_id=${query.userId}` : Prisma.empty} ORDER BY x.id LIMIT ${query.limit}`,
      );
    return rows.map((row) => ({
      id: row.id,
      cells: [
        row.id,
        pid,
        row.taskId,
        row.userId,
        row.displayName,
        row.workDate.toISOString().slice(0, 10),
        row.hours.toNumber(),
        row.note,
      ],
    }));
  }
  private async taskBatch(
    { tx, tid, pid, common }: ExportBatchContext,
    q: TaskQuery,
  ): Promise<Row[]> {
    const { filters, select } = this.workFilters('tasks', q, tid, pid);
    const query = q;

    const t = q;
    const rows = z
      .array(taskRow)
      .parse(
        await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ ${select},x.requirement_id AS requirementId,x.estimate_hours AS estimate,x.due_date AS dueDate FROM tasks x LEFT JOIN users u ON u.id=x.assignee_id WHERE ${common} ${filters} ${t.parentTaskId ? Prisma.sql`AND x.parent_task_id=${t.parentTaskId}` : Prisma.empty} ${t.unlinked ? Prisma.sql`AND x.requirement_id IS NULL` : t.requirementId ? Prisma.sql`AND x.requirement_id=${t.requirementId}` : Prisma.empty} ${t.dueFrom ? Prisma.sql`AND x.due_date>=${calendarDate(t.dueFrom)}` : Prisma.empty} ${t.dueTo ? Prisma.sql`AND x.due_date<=${calendarDate(t.dueTo)}` : Prisma.empty} ORDER BY x.id LIMIT ${query.limit}`,
      );
    return rows.map((row) => ({
      id: row.id,
      cells: [
        row.id,
        pid,
        row.title,
        row.status,
        row.priority,
        row.assigneeId,
        row.displayName,
        row.iterationId,
        row.requirementId,
        row.estimate === null ? null : row.estimate.toNumber(),
        row.dueDate?.toISOString().slice(0, 10) ?? null,
        row.createdAt.toISOString(),
        row.updatedAt.toISOString(),
      ],
    }));
  }
  private async requirementBatch(
    { tx, tid, pid, common }: ExportBatchContext,
    q: RequirementQuery,
  ): Promise<Row[]> {
    const query = q;
    const { filters, select } = this.workFilters('requirements', q, tid, pid);
    const keyword =
      'q' in query && query.q
        ? Prisma.sql`AND (x.title LIKE ${'%' + query.q + '%'} OR x.code LIKE ${'%' + query.q + '%'})`
        : Prisma.empty;
    const rows = z
      .array(workRow)
      .parse(
        await tx.$queryRaw`SELECT /*+ MAX_EXECUTION_TIME(2000) */ ${select} FROM requirements x LEFT JOIN users u ON u.id=x.assignee_id WHERE ${common} ${filters} ${keyword} ORDER BY x.id LIMIT ${query.limit}`,
      );
    return rows.map((row) => ({
      id: row.id,
      cells: [
        row.id,
        pid,
        row.title,
        row.status,
        row.priority,
        row.assigneeId,
        row.displayName,
        row.iterationId,
        row.createdAt.toISOString(),
        row.updatedAt.toISOString(),
      ],
    }));
  }
  async openXmind(
    actor: Actor,
    tid: string,
    pid: string,
    query: z.infer<typeof testCaseExportQuery>,
  ): Promise<Buffer> {
    return runHeavyQuery(tid, async () => {
      const requirement = await this.db.$transaction(async (tx) => {
        await this.access.project(actor, tid, pid, { tx });
        const row = await tx.requirements.findFirst({
          where: { id: query.requirementId, tenantId: tid, projectId: pid },
          select: { code: true, title: true },
        });
        if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        return row;
      });
      const cases: XmindCase[] = [];
      let after: string | null = null,
        bytes = 0;
      const createdBefore = new Date();
      for (;;) {
        const rows = await this.batch(
          actor,
          tid,
          pid,
          { kind: 'test-cases', query },
          after,
          createdBefore,
        );
        for (const row of rows) {
          if (!row.testCase) throw new BusinessError(500, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
          bytes += Buffer.byteLength(JSON.stringify(row.testCase));
          if (bytes > 5 * 1024 * 1024) throw new BusinessError(413, 'EXPORT_TOO_LARGE');
          cases.push(row.testCase);
        }
        if (rows.length < query.limit) break;
        after = rows.at(-1)?.id ?? null;
      }
      const file = await xmindFile(`${requirement.code} ${requirement.title}`, cases);
      if (file.length > 5 * 1024 * 1024) throw new BusinessError(413, 'EXPORT_TOO_LARGE');
      await this.access.project(actor, tid, pid);
      return file;
    });
  }
  async open(actor: Actor, tid: string, pid: string, input: ExportInput): Promise<Readable> {
    const { kind, query: q } = input;
    await this.access.project(actor, tid, pid, {
      ...(kind === 'time-entries' ? { manage: true } : {}),
    });
    let resolveReady: (stream: Readable) => void = () => {},
      rejectReady: (error: unknown) => void = () => {};
    const ready = new Promise<Readable>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    let stream: Readable | undefined,
      inFlight: Promise<Row[]> | null = null;
    void runHeavyQuery(tid, async () => {
      const createdBefore = new Date();
      inFlight = this.batch(actor, tid, pid, input, null, createdBefore);
      const first = await inFlight;
      const header =
        kind === 'test-cases'
          ? [
              '用例编号',
              '用例名称',
              '需求编号',
              '需求名称',
              '业务模块',
              '责任人',
              '优先级',
              '测试方式',
              '用例状态',
              '测试状态',
              '前置条件',
              '操作步骤',
              '预期结果',
              '适用范围',
              '创建时间',
              '更新时间',
            ]
          : kind === 'tasks'
            ? [
                'id',
                'projectId',
                'title',
                'status',
                'priority',
                'assigneeId',
                'assigneeName',
                'iterationId',
                'requirementId',
                'estimateHours',
                'dueDate',
                'createdAt',
                'updatedAt',
              ]
            : kind === 'requirements'
              ? [
                  'id',
                  'projectId',
                  'title',
                  'status',
                  'priority',
                  'assigneeId',
                  'assigneeName',
                  'iterationId',
                  'createdAt',
                  'updatedAt',
                ]
              : kind === 'time-entries'
                ? [
                    'id',
                    'projectId',
                    'taskId',
                    'userId',
                    'displayName',
                    'workDate',
                    'hours',
                    'note',
                  ]
                : [
                    'code',
                    'title',
                    'status',
                    'resolution',
                    'severity',
                    'scene',
                    'priority',
                    'reporterId',
                    'reporterName',
                    'assigneeId',
                    'assigneeName',
                    'requirementCode',
                    'requirementTitle',
                    'iterationCode',
                    'iterationName',
                    'testCaseCode',
                    'testCaseTitle',
                    'relatedTaskId',
                    'createdAt',
                    'updatedAt',
                    'fixedAt',
                    'closedAt',
                    'commitSha',
                    'pullRequestUrl',
                    'ciRunUrl',
                    'descriptionMd',
                  ];
      const batch = (after: string) => {
        inFlight = this.batch(actor, tid, pid, input, after, createdBefore);
        return inFlight;
      };
      async function* generate() {
        let rows = first;
        while (rows.length) {
          for (const row of rows) {
            if (stream?.destroyed) return;
            yield row.cells;
          }
          if (rows.length < q.limit) return;
          const last = rows.at(-1);
          if (!last) return;
          rows = await batch(last.id);
        }
      }
      stream = Readable.from(
        xlsxChunks(header, generate(), () => stream?.destroyed ?? false),
        {
          objectMode: false,
          highWaterMark: 16 * 1024,
        },
      );
      resolveReady(stream);
      try {
        await finished(stream);
      } catch {
        /* Fastify aborts the response; never append a JSON error after workbook bytes. */
      }
      // A disconnect can close the stream during an awaited DB read. Keep admission
      // until that actual query settles; no transaction waits for a slow consumer.
      if (inFlight !== null) await inFlight.catch(() => undefined);
    }).catch((error: unknown) => {
      if (stream) stream.destroy(error instanceof Error ? error : new Error('Export failed'));
      rejectReady(error);
    });
    return ready;
  }
}
