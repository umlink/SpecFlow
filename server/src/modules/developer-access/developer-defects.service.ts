import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { decodeCursor, encodeCursor } from '../../common/utils/cursor.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { DefectsService } from '../defects/defects.service.js';
import { defectStatus } from '../defects/defect-status.js';
import type { Actor } from '../identity/actor.js';
import type {
  ListDefectsInput,
  MyDefectsInput,
  ReportMyDefectFixInput,
  UpdateMyDefectWorkInput,
} from './developer-defects.dto.js';

/** Statuses the owner still has to act on: closed and ready_for_retest are left out by default. */
const openDefectStatuses = ['reported', 'in_progress', 'waiting_design', 'reopened'];

@Injectable()
export class DeveloperDefectsService {
  constructor(
    private readonly defects: DefectsService,
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private tenant(actor: Actor): string {
    if (!actor.tenantId || !actor.personalTokenId)
      throw new BusinessError(401, commonErrorCodes.AUTH_REQUIRED);
    return actor.tenantId;
  }

  list(actor: Actor, input: ListDefectsInput) {
    return this.defects.list(actor, this.tenant(actor), input.projectId, input);
  }
  /**
   * Defects assigned to the owner across the projects they can read. Membership scoping keeps the
   * result inside what access.project would allow, without asking the user for a project first.
   */
  async listMine(actor: Actor, input: MyDefectsInput) {
    const tenantId = this.tenant(actor);
    const statuses = input.status ?? (input.code ? defectStatus.options : openDefectStatuses);
    return this.db.$transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const memberships = await tx.projectMembers.findMany({
        where: {
          tenantId,
          userId: actor.userId,
          status: 'active',
          projectIdRelation: { status: 'active' },
        },
        select: { projectId: true, projectIdRelation: { select: { key: true, name: true } } },
      });
      const binding = {
        tenantId,
        userId: actor.userId,
        statuses,
        ...(input.code ? { code: input.code } : {}),
        resource: 'my-defects',
      };
      const cursor = decodeCursor(input.cursor, binding);
      if (!memberships.length)
        return {
          items: [],
          total: 0,
          statuses,
          pageInfo: { hasMore: false, nextCursor: null },
        };
      const where: Prisma.DefectsWhereInput = {
        tenantId,
        projectId: { in: memberships.map((membership) => membership.projectId) },
        assigneeId: actor.userId,
        status: { in: statuses },
        ...(input.code ? { code: input.code } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.defects.findMany({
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
            projectId: true,
            title: true,
            status: true,
            severity: true,
            scene: true,
            category: true,
            priority: true,
            version: true,
            updatedAt: true,
            requirementCodeSnapshot: true,
            requirementTitleSnapshot: true,
          },
        }),
        tx.defects.count({ where }),
      ]);
      const items = rows.slice(0, input.limit),
        last = items.at(-1),
        hasMore = rows.length > input.limit;
      const projects = new Map(
        memberships.map((membership) => [membership.projectId, membership.projectIdRelation]),
      );
      return {
        items: items.map(({ updatedAt, ...row }) => ({
          ...row,
          updatedAt: updatedAt.toISOString(),
          projectKey: projects.get(row.projectId)?.key ?? null,
          projectName: projects.get(row.projectId)?.name ?? null,
        })),
        total,
        statuses,
        pageInfo: {
          hasMore,
          nextCursor:
            hasMore && last ? encodeCursor({ at: last.updatedAt, id: last.id }, binding) : null,
        },
      };
    });
  }

  async get(actor: Actor, input: { projectId: string; defectId: string }) {
    const tenantId = this.tenant(actor);
    const defect = await this.defects.get(actor, tenantId, input.projectId, input.defectId);
    const scope = await this.access.project(actor, tenantId, input.projectId);
    return {
      ...defect,
      readOnly:
        scope.project.status !== 'active' ||
        defect.assignee?.id !== actor.userId ||
        !openDefectStatuses.includes(defect.status),
    };
  }

  async update(actor: Actor, input: UpdateMyDefectWorkInput, origin?: 'developer-rest') {
    const tenantId = this.tenant(actor);
    const current = await this.defects.get(actor, tenantId, input.projectId, input.defectId);
    if (current.reporter.id !== actor.userId && current.assignee?.id !== actor.userId)
      throw new BusinessError(
        403,
        commonErrorCodes.FORBIDDEN,
        'Only your reported or assigned defects can be updated.',
      );
    return this.defects.transition(
      actor,
      tenantId,
      input.projectId,
      input.defectId,
      {
        version: input.version,
        to: input.to,
        ...(input.resolution !== undefined ? { resolution: input.resolution } : {}),
        ...(input.reasonMd !== undefined ? { reasonMd: input.reasonMd } : {}),
      },
      input.idempotencyKey,
      origin,
    );
  }

  async reportFix(actor: Actor, input: ReportMyDefectFixInput, origin?: 'developer-rest') {
    const tenantId = this.tenant(actor);
    const current = await this.defects.get(actor, tenantId, input.projectId, input.defectId);
    if (current.reporter.id !== actor.userId && current.assignee?.id !== actor.userId)
      throw new BusinessError(
        403,
        commonErrorCodes.FORBIDDEN,
        'Only your reported or assigned defects can report a fix.',
      );
    return this.defects.reportFix(
      actor,
      tenantId,
      input.projectId,
      input.defectId,
      {
        version: input.version,
        result: input.result,
        ...(origin === 'developer-rest'
          ? {
              summaryMd: [
                input.result === 'fix_available'
                  ? '已修复；AI测试通过（客户端自报），等待测试人员人工复测，尚未关闭。'
                  : 'AI检查未全部通过或未验证（客户端自报），保持当前处理状态。',
                input.summaryMd ?? '',
                ...(input.checks ?? []).map(
                  (check) =>
                    `${check.name}: ${check.status}${check.details ? ` — ${check.details}` : ''}`,
                ),
              ].join('\n\n'),
            }
          : input.summaryMd !== undefined
            ? { summaryMd: input.summaryMd }
            : {}),
        ...(input.commitSha !== undefined ? { commitSha: input.commitSha } : {}),
        ...(input.branch !== undefined ? { branch: input.branch } : {}),
        ...(input.pullRequestUrl !== undefined ? { pullRequestUrl: input.pullRequestUrl } : {}),
        ...(input.ciRunUrl !== undefined ? { ciRunUrl: input.ciRunUrl } : {}),
        ...(origin === 'developer-rest'
          ? { clientName: 'SpecFlow' }
          : input.clientName !== undefined
            ? { clientName: input.clientName }
            : {}),
        ...(input.checks !== undefined ? { checks: input.checks } : {}),
      },
      input.idempotencyKey,
      origin,
    );
  }
}
