import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { writeAudit } from '../../common/utils/audit.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { isProjectManager } from '../access/project-permissions.js';
import type { Actor } from '../identity/actor.js';
import {
  projectCodingRulesResponse,
  updateProjectCodingRules,
} from './dto/project-coding-rules.dto.js';

const rulesSelect = {
  contentMd: true,
  version: true,
  updatedAt: true,
  editor: { select: { id: true, displayName: true } },
} satisfies Prisma.ProjectCodingRulesSelect;
type RulesRow = Prisma.ProjectCodingRulesGetPayload<{ select: typeof rulesSelect }>;

function response(row: RulesRow | null, canEdit: boolean) {
  return projectCodingRulesResponse.parse({
    contentMd: row?.contentMd ?? '',
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt.toISOString() ?? null,
    updatedBy: row?.editor ?? null,
    canEdit,
  });
}

@Injectable()
export class ProjectCodingRulesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  get(actor: Actor, tenantId: string, projectId: string) {
    return this.db.$transaction(async (tx) => {
      const scope = await this.access.project(actor, tenantId, projectId, { tx, protect: true });
      const row = await tx.projectCodingRules.findUnique({
        where: { tenantId_projectId: { tenantId, projectId } },
        select: rulesSelect,
      });
      return response(row, scope.project.status === 'active' && isProjectManager(actor, scope));
    });
  }

  save(
    actor: Actor,
    tenantId: string,
    projectId: string,
    input: z.infer<typeof updateProjectCodingRules>,
  ) {
    return dbTransaction(this.db, async (tx) => {
      await this.access.project(actor, tenantId, projectId, {
        tx,
        manage: true,
        write: true,
        exclusiveProject: true,
      });
      const where = { tenantId_projectId: { tenantId, projectId } };
      const current = await tx.projectCodingRules.findUnique({ where, select: rulesSelect });
      if ((current?.version ?? 0) !== input.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);

      const contentMd = input.contentMd.trim() ? input.contentMd : '';
      if (contentMd === (current?.contentMd ?? '')) return response(current, true);
      const change = { contentMd, version: input.version + 1, updatedBy: actor.userId };
      const saved = await tx.projectCodingRules.upsert({
        where,
        create: { tenantId, projectId, ...change },
        update: change,
        select: rulesSelect,
      });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'project.coding_rules.update',
        objectType: 'project',
        objectId: projectId,
        metadata: { version: saved.version },
      });
      return response(saved, true);
    });
  }
}
