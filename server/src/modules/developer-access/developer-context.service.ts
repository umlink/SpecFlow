import { createHash } from 'node:crypto';
import { schedulableIterationStatus } from '../iterations/iteration-status.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { RequirementsService } from '../requirements/requirements.service.js';
import { RequirementResourcesService } from '../requirements/requirement-resources.service.js';
import { clarification, requirementQuery } from '../requirements/dto/requirements.dto.js';
import { TasksService } from '../tasks/tasks.service.js';
import { taskQuery } from '../tasks/dto/tasks.dto.js';
import { CommentsService } from '../comments/comments.service.js';
import { commentsQuery } from '../comments/dto/comments.dto.js';
import { DefectsService } from '../defects/defects.service.js';
import { historyQuery } from '../work-items/work-item.dto.js';
import { TaskTechnicalPlansService } from '../tasks/task-technical-plans.service.js';
import { ProjectCodingRulesService } from '../projects/project-coding-rules.service.js';
import { taskExecutionStatusValues, taskStatusValues } from '../work-items/work-item-status.js';

export const projectInput = z.strictObject({ projectId: z.uuid() });
export const documentPageInput = commentsQuery.extend({ projectId: z.uuid() });
export const myTasksInput = projectInput.extend({
  code: taskQuery.shape.code,
  iterationId: z.uuid().optional(),
  requirementId: z.uuid().optional(),
  status: z.enum([...taskStatusValues, 'all', 'unfinished']).optional(),
  limit: z.number().int().min(1).max(100).default(20),
  cursor: z.string().max(2048).optional(),
});
export const requirementsInput = projectInput.extend(requirementQuery.shape);
export const requirementInput = projectInput
  .extend({
    requirementId: z.uuid(),
    resourceId: z.uuid().optional(),
    contentRevision: z.number().int().positive().optional(),
    taskLimit: z.number().int().min(1).max(100).optional(),
    taskCursor: z.string().max(2048).optional(),
    includeRelatedTasks: z.boolean().optional(),
  })
  .refine(
    (v) => Boolean(v.resourceId) === (v.contentRevision !== undefined),
    'File ID and content revision must be supplied together',
  )
  .refine(
    (v) =>
      v.includeRelatedTasks !== false || (v.taskLimit === undefined && v.taskCursor === undefined),
    'Task pagination requires includeRelatedTasks',
  );
export const taskInput = projectInput.extend({
  taskId: z.uuid(),
  includeRelatedTasks: z.boolean().optional(),
  execution: z
    .strictObject({
      includePlan: z.boolean().optional(),
      includeCodingRules: z.boolean().optional(),
      knownRequirementHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .optional(),
});
/** No arguments: the organization comes from the token, never from the caller. */
export const tenantInput = z.strictObject({});
export const projectListInput = z.strictObject({
  status: z.enum(['active', 'archived']).default('active'),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2048).optional(),
});
export const availableIterationsInput = projectInput.extend({
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2048).optional(),
});

@Injectable()
export class DeveloperContextService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly requirements: RequirementsService,
    private readonly resources: RequirementResourcesService,
    private readonly tasks: TasksService,
    private readonly comments: CommentsService,
    private readonly defects: DefectsService,
    private readonly plans: TaskTechnicalPlansService,
    private readonly codingRules: ProjectCodingRulesService,
  ) {}
  private tenant(actor: Actor) {
    if (!actor.personalTokenId || !actor.tenantId)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return actor.tenantId;
  }
  async authorize(actor: Actor, projectId: string) {
    await this.access.project(actor, this.tenant(actor), projectId);
  }
  /** Token scope only. The organization always comes from the token, never from tool arguments. */
  async tenantContext(actor: Actor) {
    const tenantId = this.tenant(actor);
    const scope = await this.access.tenant(actor, tenantId);
    const [user, token, readableProjectCount] = await Promise.all([
      this.db.users.findUnique({
        where: { id: actor.userId },
        select: { displayName: true },
      }),
      actor.personalTokenId
        ? this.db.personalAccessTokens.findUnique({
            where: { id: actor.personalTokenId },
            select: { name: true, expiresAt: true },
          })
        : null,
      this.db.projectMembers.count({
        where: {
          tenantId,
          userId: actor.userId,
          status: 'active',
          projectIdRelation: { status: 'active' },
        },
      }),
    ]);
    return {
      tenant: { id: scope.tenant.id, name: scope.tenant.name, status: scope.tenant.status },
      userId: actor.userId,
      userDisplayName: user?.displayName ?? null,
      token: token
        ? {
            name: token.name,
            expiresAt: token.expiresAt.toISOString(),
          }
        : null,
      readableProjectCount,
    };
  }
  /** Only projects whose content the token owner may actually read: active membership, same rule as access.project. */
  async listMyProjects(actor: Actor, input: z.infer<typeof projectListInput>) {
    const tenantId = this.tenant(actor);
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const binding = {
        ...input,
        cursor: null,
        userId: actor.userId,
        tenantId,
        resource: 'developer-projects',
      };
      const cursor = decodeCursor(input.cursor, binding);
      const where: Prisma.ProjectsWhereInput = {
        tenantId,
        status: input.status,
        projectMembersByProjectId: { some: { userId: actor.userId, status: 'active' } },
      };
      const [rows, total] = await Promise.all([
        tx.projects.findMany({
          where: {
            AND: [
              where,
              ...(cursor
                ? [
                    {
                      OR: [
                        { updatedAt: { lt: cursor.at } },
                        { updatedAt: cursor.at, id: { lt: cursor.id } },
                      ],
                    },
                  ]
                : []),
            ],
          },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: input.limit + 1,
          select: {
            id: true,
            key: true,
            name: true,
            status: true,
            version: true,
            updatedAt: true,
            projectMembersByProjectId: {
              where: { userId: actor.userId, status: 'active' },
              select: { role: true },
              take: 1,
            },
          },
        }),
        tx.projects.count({ where }),
      ]);
      const items = rows.slice(0, input.limit),
        last = items.at(-1),
        hasMore = rows.length > input.limit;
      // One grouped count instead of a query per project; a coarse hint for choosing, not the task list.
      const counts = items.length
        ? await tx.tasks.groupBy({
            by: ['projectId'],
            where: {
              tenantId,
              projectId: { in: items.map((item) => item.id) },
              assigneeId: actor.userId,
              status: { in: [...taskExecutionStatusValues] },
            },
            _count: { _all: true },
          })
        : [];
      return {
        items: items.map(({ projectMembersByProjectId, updatedAt, ...row }) => ({
          ...row,
          updatedAt: updatedAt.toISOString(),
          role: projectMembersByProjectId[0]?.role ?? null,
          openTaskCount: counts.find((count) => count.projectId === row.id)?._count._all ?? 0,
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
        readOnly: input.status === 'archived',
      };
    });
  }
  async availableIterations(actor: Actor, input: z.infer<typeof availableIterationsInput>) {
    const tenantId = this.tenant(actor);
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, input.projectId, { tx });
      const binding = {
        ...input,
        cursor: null,
        tenantId,
        userId: actor.userId,
        resource: 'developer-available-iterations',
      };
      const cursor = decodeCursor(input.cursor, binding);
      const where: Prisma.IterationsWhereInput = {
        tenantId,
        projectId: input.projectId,
        status: { in: [...schedulableIterationStatus.options] },
      };
      const [rows, total] = await Promise.all([
        tx.iterations.findMany({
          where: {
            AND: [
              where,
              ...(cursor
                ? [
                    {
                      OR: [
                        { updatedAt: { lt: cursor.at } },
                        { updatedAt: cursor.at, id: { lt: cursor.id } },
                      ],
                    },
                  ]
                : []),
            ],
          },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: input.limit + 1,
          select: {
            id: true,
            code: true,
            name: true,
            status: true,
            version: true,
            plannedStartDate: true,
            plannedEndDate: true,
            updatedAt: true,
          },
        }),
        tx.iterations.count({ where }),
      ]);
      const items = rows.slice(0, input.limit);
      const last = items.at(-1);
      const hasMore = rows.length > input.limit;
      return {
        items: items.map(({ updatedAt: _updatedAt, ...row }) => ({
          ...row,
          plannedStartDate: row.plannedStartDate.toISOString().slice(0, 10),
          plannedEndDate: row.plannedEndDate.toISOString().slice(0, 10),
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
        readOnly: scope.project.status !== 'active',
      };
    });
  }
  async project(actor: Actor, input: z.infer<typeof projectInput>) {
    const tenantId = this.tenant(actor);
    const context = await this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, input.projectId, { tx });
      const project = await tx.projects.findFirstOrThrow({
        where: { tenantId, id: input.projectId },
        select: { id: true, name: true, key: true, description: true, version: true, status: true },
      });
      const iterations = await tx.iterations.findMany({
        where: {
          tenantId,
          projectId: input.projectId,
          status: { in: [...schedulableIterationStatus.options] },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 11,
        select: { id: true, code: true, name: true, goalMd: true, status: true, version: true },
      });
      return {
        project,
        iterations: { items: iterations.slice(0, 10), hasMore: iterations.length > 10 },
      };
    });
    const requirements = await this.requirements.list(
      actor,
      tenantId,
      input.projectId,
      requirementQuery.parse({ limit: 10 }),
    );
    return {
      tenantId,
      userId: actor.userId,
      ...context,
      requirements,
      readOnly: context.project.status !== 'active',
    };
  }
  async myTasks(actor: Actor, input: z.infer<typeof myTasksInput>) {
    const tenantId = this.tenant(actor);
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, input.projectId, { tx });
      const binding = {
        ...input,
        cursor: null,
        userId: actor.userId,
        tenantId,
        resource: 'developer-tasks',
      };
      const cursor = decodeCursor(input.cursor, binding);
      let status: Prisma.TasksWhereInput['status'];
      if (input.status === 'unfinished') status = { in: [...taskExecutionStatusValues] };
      else if (input.status !== 'all') status = input.status;
      const where: Prisma.TasksWhereInput = {
        tenantId,
        projectId: input.projectId,
        assigneeId: actor.userId,
        ...(input.iterationId ? { iterationId: input.iterationId } : {}),
        ...(input.requirementId ? { requirementId: input.requirementId } : {}),
        ...(input.code ? { code: input.code } : {}),
        ...(status && { status }),
        ...(!input.status && !input.code
          ? {
              AND: [
                {
                  OR: [
                    { status: { in: ['in_progress', 'blocked'] } },
                    {
                      status: 'todo',
                      OR: [
                        { requirementId: null },
                        {
                          requirementIdRelation: {
                            status: { in: ['confirmed', 'in_progress', 'done'] },
                          },
                        },
                      ],
                    },
                  ],
                },
                ...(scope.project.status === 'archived' ? [{ id: { in: [] } }] : []),
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.tasks.findMany({
          where: {
            AND: [
              where,
              ...(cursor
                ? [
                    {
                      OR: [
                        { updatedAt: { lt: cursor.at } },
                        { updatedAt: cursor.at, id: { lt: cursor.id } },
                      ],
                    },
                  ]
                : []),
            ],
          },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take: input.limit + 1,
          select: {
            id: true,
            code: true,
            title: true,
            status: true,
            priority: true,
            iterationId: true,
            requirementId: true,
            version: true,
            updatedAt: true,
            requirementIdRelation: { select: { clarifications: true } },
          },
        }),
        tx.tasks.count({ where }),
      ]);
      const items = rows.slice(0, input.limit),
        last = items.at(-1),
        hasMore = rows.length > input.limit;
      return {
        items: items.map(({ requirementIdRelation, updatedAt, ...row }) => ({
          ...row,
          updatedAt: updatedAt.toISOString(),
          needsClarification: requirementIdRelation
            ? z
                .array(clarification)
                .parse(requirementIdRelation.clarifications ?? [])
                .some((item) => item.decision === null)
            : false,
        })),
        total,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
        groupBy: 'iterationId',
        readOnly: scope.project.status !== 'active',
      };
    });
  }
  listRequirements(actor: Actor, input: z.infer<typeof requirementsInput>) {
    const { projectId, ...query } = input;
    return this.requirements.list(
      actor,
      this.tenant(actor),
      projectId,
      requirementQuery.parse(query),
    );
  }
  listComments(actor: Actor, input: z.infer<typeof documentPageInput>) {
    const { projectId, ...query } = input;
    return this.comments.list(actor, this.tenant(actor), projectId, query);
  }
  async statusHistory(actor: Actor, input: z.infer<typeof documentPageInput>) {
    const tenantId = this.tenant(actor);
    const { projectId, documentType, documentId, limit, cursor } = input;
    const query = historyQuery.parse({ limit, cursor });
    switch (documentType) {
      case 'requirement':
        return this.requirements.history(actor, tenantId, projectId, documentId, query);
      case 'task':
        return this.tasks.history(actor, tenantId, projectId, documentId, query);
      case 'defect':
        // The existing history query alone permits an empty result for an unknown ID.
        // Check the scoped object first so missing/wrong-project IDs are not presented as no history.
        await this.defects.get(actor, tenantId, projectId, documentId);
        return this.defects.history(actor, tenantId, projectId, documentId, query);
    }
  }
  private async iteration(actor: Actor, projectId: string, id: string | null) {
    if (!id) return null;
    const tenantId = this.tenant(actor);
    return this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      return tx.iterations.findFirst({
        where: { id, tenantId, projectId },
        select: { id: true, code: true, name: true, goalMd: true, status: true, version: true },
      });
    });
  }
  async requirement(actor: Actor, input: z.infer<typeof requirementInput>, signal: AbortSignal) {
    const tenantId = this.tenant(actor),
      scope = { tenantId, projectId: input.projectId, requirementId: input.requirementId };
    const requirement = await this.requirements.get(
      actor,
      tenantId,
      input.projectId,
      input.requirementId,
    );
    // Both directories share a tree version and must come from the same snapshot.
    const directory = await this.resources.list(actor, scope, 'all');
    let document = null;
    if (input.resourceId) {
      const read = await this.resources.text(actor, scope, input.resourceId, 'prd', signal);
      if (read.contentRevision !== input.contentRevision)
        throw new BusinessError(409, 'SOURCE_CHANGED');
      document = read;
    }
    const tasks =
      input.includeRelatedTasks === false
        ? null
        : await this.tasks.list(
            actor,
            tenantId,
            input.projectId,
            taskQuery.parse({
              requirementId: input.requirementId,
              limit: input.taskLimit ?? 20,
              ...(input.taskCursor ? { cursor: input.taskCursor } : {}),
            }),
          );
    // Content reads may wait for cloud I/O: authorize once more before returning their result.
    await this.access.project(actor, tenantId, input.projectId);
    return {
      requirement,
      iteration: await this.iteration(actor, input.projectId, requirement.iterationId),
      prds: {
        treeVersion: directory.treeVersion,
        items: directory.items
          .filter((n) => n.category === 'prd')
          .map((n) => ({ ...n, contentRead: n.id === input.resourceId })),
        document,
      },
      tasks,
      relatedTasksIncluded: input.includeRelatedTasks !== false,
      prototypes: {
        items: directory.items
          .filter((n) => n.category === 'prototype')
          .map((node) => ({ ...node, contentRead: false })),
      },
      otherAttachmentsRead: false,
      readOnly: true,
    };
  }
  async task(actor: Actor, input: z.infer<typeof taskInput>, signal: AbortSignal) {
    const tenantId = this.tenant(actor);
    const { execution, projectId, taskId } = input;
    // Read the plan before its sources. The caller still rechecks the fingerprint after reading.
    const plan = execution?.includePlan
      ? await this.plans.get(actor, tenantId, projectId, taskId)
      : undefined;
    const task = await this.tasks.get(actor, tenantId, projectId, taskId);
    const requirement = task.requirementId
      ? await this.requirement(
          actor,
          {
            projectId: input.projectId,
            requirementId: task.requirementId,
            includeRelatedTasks: input.includeRelatedTasks ?? false,
          },
          signal,
        )
      : null;
    const rules = execution?.includeCodingRules
      ? await this.codingRules.get(actor, tenantId, projectId)
      : undefined;
    const scope = await this.access.project(actor, tenantId, projectId);
    const writable =
      scope.project.status === 'active' &&
      task.assignee?.id === actor.userId &&
      taskExecutionStatusValues.some((status) => status === task.status);
    const availableActions: string[] = [];
    if (writable) {
      availableActions.push('update_my_task_state');
      if (task.status === 'in_progress' && requirement?.requirement.status !== 'cancelled')
        availableActions.push('complete_my_task');
    }
    // Only omit identical source data. Always return live task state and permissions.
    const requirementHash =
      execution && requirement && !input.includeRelatedTasks
        ? createHash('sha256').update(JSON.stringify(requirement)).digest('hex')
        : undefined;
    return {
      task,
      ...(plan && { plan }),
      ...(rules && { codingRules: { version: rules.version, contentMd: rules.contentMd } }),
      ...(requirementHash && { requirementHash }),
      requirement:
        requirementHash && requirementHash === execution?.knownRequirementHash ? null : requirement,
      iteration:
        requirement?.iteration?.id === task.iterationId
          ? requirement.iteration
          : await this.iteration(actor, input.projectId, task.iterationId),
      availableActions,
      readOnly: !writable,
    };
  }
}
