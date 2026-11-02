import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DeveloperClientGuides } from '@prisma/client';
import type { z } from 'zod';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import type { guideBody, guideQuery } from './developer-guides.dto.js';

const summarySelect = {
  id: true,
  type: true,
  name: true,
  enabled: true,
  sortOrder: true,
  updatedAt: true,
} as const;
const view = (row: Omit<DeveloperClientGuides, 'markdown'>) => ({
  ...row,
  updatedAt: row.updatedAt.toISOString(),
});
const detail = (row: DeveloperClientGuides) => ({ ...view(row), markdown: row.markdown });

@Injectable()
export class DeveloperGuidesService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private async authorize(actor: Actor, tenantId: string | null, tx: Prisma.TransactionClient) {
    if (tenantId !== null) {
      await this.access.tenant(actor, tenantId, { tx });
    } else {
      const account = await this.access.account(actor, { tx });
      if (account.platformRole !== 'platform_admin')
        throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    }
  }

  list(actor: Actor, query: z.infer<typeof guideQuery>, tenantId: string | null = null) {
    return this.db.$transaction(async (tx) => {
      await this.authorize(actor, tenantId, tx);
      const where = tenantId === null ? {} : { enabled: true };
      const [rows, total] = await Promise.all([
        tx.developerClientGuides.findMany({
          where,
          select: summarySelect,
          skip: query.offset,
          take: query.limit,
          orderBy: [{ sortOrder: 'asc' }, { type: 'asc' }, { id: 'asc' }],
        }),
        tx.developerClientGuides.count({ where }),
      ]);
      return { items: rows.map(view), total, ...query };
    });
  }

  get(actor: Actor, id: string, tenantId: string | null = null) {
    return this.db.$transaction(async (tx) => {
      await this.authorize(actor, tenantId, tx);
      const row = await tx.developerClientGuides.findFirst({
        where: { id, ...(tenantId === null ? {} : { enabled: true }) },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return detail(row);
    });
  }

  async save(actor: Actor, input: z.infer<typeof guideBody>, id?: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.authorize(actor, null, tx);
        if (
          id &&
          !(await tx.developerClientGuides.findUnique({ where: { id }, select: { id: true } }))
        )
          throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
        const row = id
          ? await tx.developerClientGuides.update({ where: { id }, data: input })
          : await tx.developerClientGuides.create({ data: { id: newId(), ...input } });
        await writeAudit(tx, {
          actorUserId: actor.userId,
          action: id ? 'developer_guide.update' : 'developer_guide.create',
          objectType: 'developer_client_guide',
          objectId: row.id,
          metadata: { type: row.type, enabled: row.enabled, sortOrder: row.sortOrder },
        });
        return detail(row);
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new BusinessError(
          409,
          commonErrorCodes.STATE_CONFLICT,
          '该客户端类型已存在，请使用其他类型标识。',
        );
      throw error;
    }
  }
}
