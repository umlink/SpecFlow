import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { projectCodingRulesResponse } from '../projects/dto/project-coding-rules.dto.js';
import { resourceNode } from '../requirements/dto/requirement-resources.dto.js';
import { requirementResponse } from '../requirements/dto/requirements.dto.js';
import { taskSummary } from '../tasks/dto/tasks.dto.js';
import { maxRelatedTasks } from './developer-planning.dto.js';

const version = z.number().int().nonnegative();
const revisions = z.strictObject({
  requirementVersion: version,
  contentChangeRevision: version,
  treeVersion: version,
  taskSetHash: z.string().regex(/^[a-f0-9]{64}$/),
  codingRulesVersion: version,
});
export const requirementSyncInput = z.strictObject({
  projectId: z.uuid(),
  requirementId: z.uuid(),
  known: revisions.partial().optional(),
});

const requirementFields = {
  id: true,
  code: true,
  title: true,
  status: true,
  priority: true,
  version: true,
  iterationId: true,
  descriptionMd: true,
  acceptanceCriteriaMd: true,
  clarifications: true,
} as const;
const taskFields = {
  id: true,
  code: true,
  title: true,
  status: true,
  priority: true,
  version: true,
  parentTaskId: true,
  iterationId: true,
} as const;
const resourceFields = {
  id: true,
  category: true,
  nodeType: true,
  parentId: true,
  name: true,
  sortOrder: true,
  attachmentId: true,
  contentRevision: true,
  version: true,
} as const;
const assignee = { assigneeId: z.uuid().nullable() };
export const requirementSyncResponse = z.strictObject({
  projectId: z.uuid(),
  requirementId: z.uuid(),
  projectStatus: z.enum(['active', 'archived']),
  current: revisions,
  changed: z.boolean(),
  changes: z.strictObject({
    requirement: requirementResponse.pick(requirementFields).required().extend(assignee).optional(),
    resources: z.array(resourceNode.pick(resourceFields)).optional(),
    tasks: z
      .array(taskSummary.pick(taskFields).required().extend(assignee))
      .max(maxRelatedTasks)
      .optional(),
    codingRules: projectCodingRulesResponse.pick({ version: true, contentMd: true }).optional(),
  }),
});

@Injectable()
export class DeveloperRequirementSyncService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  async read(actor: Actor, input: z.infer<typeof requirementSyncInput>) {
    const tenantId = actor.tenantId;
    if (!tenantId || !actor.personalTokenId) throw new BusinessError(401, 'AUTH_REQUIRED');
    const { projectId, requirementId, known } = input;
    const scope = { tenantId, projectId, requirementId };
    const where = { tenantId, projectId, id: requirementId };
    // A single consistent read prevents mixing a new version with old content or a partial task set.
    return this.db.$transaction(
      async (tx) => {
        const { project } = await this.access.project(actor, tenantId, projectId, { tx });
        const head = await tx.requirements.findFirst({
          where,
          select: { version: true, resourceVersion: true, contentChangeRevision: true },
        });
        if (!head) throw new BusinessError(404, 'NOT_FOUND');
        const requirement =
          known?.requirementVersion === head.version
            ? null
            : await tx.requirements.findFirstOrThrow({
                where,
                select: { ...requirementFields, assigneeId: true },
              });
        const resources =
          known?.treeVersion === head.resourceVersion
            ? null
            : await tx.requirementResources.findMany({
                where: scope,
                select: resourceFields,
                orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
              });

        const tasks = await tx.tasks.findMany({
          where: scope,
          select: { ...taskFields, assigneeId: true },
          orderBy: { id: 'asc' },
          take: maxRelatedTasks + 1,
        });
        if (tasks.length > maxRelatedTasks) throw new BusinessError(413, 'TOO_LARGE');
        // Include all returned fields, even if an assignment changes without a version bump.
        const taskSetHash = createHash('sha256').update(JSON.stringify(tasks)).digest('hex');

        // Keep the version and optional Markdown on the same read view.
        const [rules] = z
          .array(
            z.object({
              version: z.coerce.number().int().nonnegative(),
              contentMd: z.string().nullable(),
            }),
          )
          .parse(
            await tx.$queryRaw`SELECT version,IF(version=${known?.codingRulesVersion ?? null},NULL,content_md) AS contentMd
          FROM project_coding_rules WHERE tenant_id=${tenantId} AND project_id=${projectId}`,
          );
        const codingRulesVersion = rules?.version ?? 0;
        const changes = {
          ...(requirement && {
            requirement: { ...requirement, clarifications: requirement.clarifications ?? [] },
          }),
          ...(resources && { resources }),
          ...(known?.taskSetHash !== taskSetHash && { tasks }),
          ...(known?.codingRulesVersion !== codingRulesVersion && {
            codingRules: { version: codingRulesVersion, contentMd: rules?.contentMd ?? '' },
          }),
        };
        return requirementSyncResponse.parse({
          projectId,
          requirementId,
          projectStatus: project.status,
          current: {
            requirementVersion: head.version,
            contentChangeRevision: head.contentChangeRevision,
            treeVersion: head.resourceVersion,
            taskSetHash,
            codingRulesVersion,
          },
          changed:
            Object.keys(changes).length > 0 ||
            known?.contentChangeRevision !== head.contentChangeRevision,
          changes,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
