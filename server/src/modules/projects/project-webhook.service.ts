import { Injectable } from '@nestjs/common';
import type { Prisma, ProjectWebhook } from '@prisma/client';
import type { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { writeAudit } from '../../common/utils/audit.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { canManageWebhook } from '../access/project-permissions.js';
import type { Actor } from '../identity/actor.js';
import {
  projectWebhookResponse,
  providerOf,
  type testProjectWebhook,
  type updateProjectWebhook,
} from './dto/project-webhook.dto.js';
import { ProjectWebhookClient, type WebhookScope } from './project-webhook-client.js';

@Injectable()
export class ProjectWebhookService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly client: ProjectWebhookClient,
  ) {}

  private response(row: ProjectWebhook | null) {
    return projectWebhookResponse.parse({
      available: this.client.available,
      version: row?.version ?? 0,
      enabled: row?.enabled ?? false,
      provider: row?.provider ?? null,
      lastDelivery: row?.lastDelivery ?? null,
      lastDeliveryAt: row?.lastDeliveryAt?.toISOString() ?? null,
    });
  }

  private async current(
    tx: Prisma.TransactionClient,
    actor: Actor,
    scope: WebhookScope,
    version?: number,
    save = false,
  ) {
    const access = await this.access.project(actor, scope.tenantId, scope.projectId, {
      tx,
      protect: true,
      write: version !== undefined,
      exclusiveProject: save,
    });
    if (!canManageWebhook(actor, access)) throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
    const row = await tx.projectWebhook.findUnique({ where: { tenantId_projectId: scope } });
    if (version !== undefined && (row?.version ?? 0) !== version)
      throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
    return row;
  }

  get(actor: Actor, scope: WebhookScope) {
    return this.db.$transaction(async (tx) => this.response(await this.current(tx, actor, scope)));
  }

  save(actor: Actor, scope: WebhookScope, input: z.infer<typeof updateProjectWebhook>) {
    return dbTransaction(this.db, async (tx) => {
      const row = await this.current(tx, actor, scope, input.version, true);
      if (!this.client.available && (input.enabled || input.webhookUrl))
        throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
      const previousUrl = row ? this.client.decrypt(scope, row.encryptedUrl) : null;
      const replacing = input.webhookUrl !== undefined && input.webhookUrl !== previousUrl;
      if (!input.webhookUrl && !row)
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      if (!input.webhookUrl && !previousUrl && input.enabled)
        throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
      if (!replacing && row?.enabled === input.enabled) return this.response(row);
      const provider = input.webhookUrl ? providerOf(input.webhookUrl) : row?.provider;
      const encryptedUrl = input.webhookUrl
        ? this.client.encrypt(scope, input.webhookUrl)
        : row?.encryptedUrl;
      if (!provider || !encryptedUrl)
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      const change = {
        enabled: input.enabled,
        provider,
        encryptedUrl,
        version: input.version + 1,
        ...(replacing ? { lastDelivery: null, lastDeliveryAt: null, lastDeliveryJobId: null } : {}),
      };
      const saved = await tx.projectWebhook.upsert({
        where: { tenantId_projectId: scope },
        create: { ...scope, ...change },
        update: change,
      });
      await writeAudit(tx, {
        tenantId: scope.tenantId,
        actorUserId: actor.userId,
        action: 'project.webhook.update',
        objectType: 'project',
        objectId: scope.projectId,
        metadata: { enabled: saved.enabled, version: saved.version, provider, replacing },
      });
      return this.response(saved);
    });
  }

  async test(actor: Actor, scope: WebhookScope, input: z.infer<typeof testProjectWebhook>) {
    const row = await this.db.$transaction((tx) => this.current(tx, actor, scope, input.version));
    if (!row && !input.webhookUrl) throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const url = input.webhookUrl ?? (row && this.client.decrypt(scope, row.encryptedUrl));
    const result = await this.client.send(
      url,
      'SpecFlow · 通知通道测试\n' + new Date().toISOString(),
    );
    return { result };
  }
}
