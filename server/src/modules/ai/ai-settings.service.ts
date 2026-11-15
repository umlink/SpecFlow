import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AiProviders, AiFeatureConfigs, TenantSettings } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { writeAudit } from '../../common/utils/audit.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { todayIn } from '../../common/utils/calendar.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AiRuntime } from '../../infrastructure/ai/ai-runtime.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import {
  builtInTemplates,
  features,
  previewTemplate,
  constraintsFor,
  templateVariables,
  validateTemplate,
} from './templates.js';
import type { AiFeature } from './templates.js';
import { providerResponseSchema } from './dto/ai.dto.js';
import { aiRequestStatusValues } from './ai-request-status.js';
import type {
  settingsPatchSchema,
  providerCreateSchema,
  providerPatchSchema,
  providerListQuerySchema,
  featurePatchSchema,
  usageQuerySchema,
} from './dto/ai.dto.js';

function providerView(row: AiProviders, affectedFeatures: string[]) {
  return providerResponseSchema.parse({
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    hasApiKey: row.apiKeyCiphertext.length > 0,
    enabled: row.enabled,
    timeoutSeconds: row.timeoutMs / 1000,
    version: row.version,
    insecureConnection: new URL(row.baseUrl).protocol === 'http:',
    affectedFeatures,
  });
}

export const settingsView = (row: TenantSettings) => ({
  aiEnabled: row.aiEnabled,
  allowTimeAggregationExternal: row.allowTimeAggregationExternal,
  aiMonthlyQuota: row.aiMonthlyQuota,
  version: row.version,
});
export const featureView = (feature: AiFeature, row: AiFeatureConfigs | null) => ({
  feature,
  enabled: row?.enabled ?? false,
  providerId: row?.providerId ?? null,
  model: row?.model ?? null,
  temperature: row?.temperature?.toNumber() ?? null,
  contextTokens: row?.contextTokens ?? null,
  maxOutputTokens: row?.maxOutputTokens ?? 8192,
  promptTemplate: row?.promptTemplate ?? null,
  version: row?.version ?? 0,
  isCustom: row?.promptTemplate !== null && row?.promptTemplate !== undefined,
});

@Injectable()
export class AiSettingsService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly runtime: AiRuntime,
  ) {}

  transaction<T>(action: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(action, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }
  async lockSettings(tx: Prisma.TransactionClient, tenantId: string, write = false) {
    const lock = write ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`;
    await tx.$queryRaw`SELECT tenant_id FROM tenant_settings WHERE tenant_id=${tenantId} ${lock}`;
    const row = await tx.tenantSettings.findUnique({ where: { tenantId } });
    if (!row) throw new BusinessError(503, commonErrorCodes.DEPENDENCY_UNAVAILABLE);
    return row;
  }
  async invalidate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    filters: { feature?: AiFeature; providerId?: string; usesTimeAggregation?: boolean } = {},
  ) {
    await tx.aiRequests.updateMany({
      where: {
        tenantId,
        ...filters,
        OR: [
          { status: aiRequestStatusValues.processing },
          { status: aiRequestStatusValues.success, confirmedAt: null },
        ],
      },
      data: {
        status: aiRequestStatusValues.invalid,
        errorCode: 'AI_REQUEST_INVALIDATED',
        finishedAt: new Date(),
      },
    });
  }
  async getSettings(actor: Actor, tenantId: string) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      return settingsView(await this.lockSettings(tx, tenantId));
    });
  }
  async patchSettings(actor: Actor, tenantId: string, body: z.infer<typeof settingsPatchSchema>) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      const row = await this.lockSettings(tx, tenantId, true);
      if (row.version !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const disabling = row.aiEnabled && body.aiEnabled === false;
      const revokingTime =
        row.allowTimeAggregationExternal && body.allowTimeAggregationExternal === false;
      if ((disabling || revokingTime) && !body.confirmAffected)
        throw new BusinessError(409, 'CONFIRM_AFFECTED_REQUIRED');
      if (body.aiEnabled === true) {
        const configs = await tx.aiFeatureConfigs.findMany({
          where: { tenantId, enabled: true },
          include: { providerIdRelation: true },
        });
        const valid = configs.some(
          (config) =>
            config.model &&
            config.providerIdRelation?.enabled &&
            config.contextTokens !== null &&
            config.maxOutputTokens < config.contextTokens,
        );
        if (!valid || !this.runtime.encryptionAvailable())
          throw new BusinessError(409, 'AI_NOT_CONFIGURED');
      }
      const next = await tx.tenantSettings.update({
        where: { tenantId },
        data: {
          ...(body.aiEnabled === undefined ? {} : { aiEnabled: body.aiEnabled }),
          ...(body.allowTimeAggregationExternal === undefined
            ? {}
            : { allowTimeAggregationExternal: body.allowTimeAggregationExternal }),
          ...(body.aiMonthlyQuota === undefined ? {} : { aiMonthlyQuota: body.aiMonthlyQuota }),
          version: { increment: 1 },
        },
      });
      if (disabling) await this.invalidate(tx, tenantId);
      else if (revokingTime) await this.invalidate(tx, tenantId, { usesTimeAggregation: true });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'ai.settings.update',
        objectType: 'tenant_settings',
        objectId: tenantId,
        metadata: {
          aiEnabled: next.aiEnabled,
          allowTimeAggregationExternal: next.allowTimeAggregationExternal,
          aiMonthlyQuota: next.aiMonthlyQuota,
        },
      });
      return settingsView(next);
    });
  }
  private async providerView(tx: Prisma.TransactionClient, row: AiProviders) {
    const bound = await tx.aiFeatureConfigs.findMany({
      where: { tenantId: row.tenantId, providerId: row.id },
      select: { feature: true },
    });
    return providerView(
      row,
      bound.map((item) => item.feature),
    );
  }
  async providers(actor: Actor, tenantId: string, query: z.infer<typeof providerListQuerySchema>) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      await this.lockSettings(tx, tenantId);
      const rows = await tx.aiProviders.findMany({
        where: { tenantId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: query.offset,
        take: query.limit,
      });
      const total = await tx.aiProviders.count({ where: { tenantId } });
      const bindings = await tx.aiFeatureConfigs.findMany({
        where: { tenantId, providerId: { in: rows.map((row) => row.id) } },
        select: { feature: true, providerId: true },
      });
      return {
        items: rows.map((row) =>
          providerView(
            row,
            bindings
              .filter((binding) => binding.providerId === row.id)
              .map((binding) => binding.feature),
          ),
        ),
        total,
        offset: query.offset,
        limit: query.limit,
      };
    });
  }
  async createProvider(
    actor: Actor,
    tenantId: string,
    body: z.infer<typeof providerCreateSchema>,
    key: string,
  ) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      await this.lockSettings(tx, tenantId, true);
      this.runtime.assertOrigin(body.baseUrl);
      return idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'ai.provider.create',
          key,
          method: 'POST',
          path: `/tenants/${tenantId}/ai/providers`,
          body,
          validateReplay: async (result) => {
            if (
              !(await tx.aiProviders.findFirst({
                where: { id: result.id, tenantId },
                select: { id: true },
              }))
            )
              throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          },
        },
        providerResponseSchema,
        async () => {
          if ((await tx.aiProviders.count({ where: { tenantId } })) >= 100)
            throw new BusinessError(409, 'PROVIDER_LIMIT_REACHED');
          const id = newId();
          const row = await tx.aiProviders.create({
            data: {
              id,
              tenantId,
              name: body.name,
              baseUrl: body.baseUrl,
              enabled: body.enabled,
              timeoutMs: body.timeoutSeconds * 1000,
              ...this.runtime.encrypt(body.apiKey, tenantId, id),
            },
          });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'ai.provider.create',
            objectType: 'ai_provider',
            objectId: id,
          });
          return this.providerView(tx, row);
        },
      );
    });
  }
  async patchProvider(
    actor: Actor,
    tenantId: string,
    providerId: string,
    body: z.infer<typeof providerPatchSchema>,
  ) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      if (body.baseUrl !== undefined) this.runtime.assertOrigin(body.baseUrl);
      await this.lockSettings(tx, tenantId, true);
      await tx.$queryRaw`SELECT id FROM ai_providers WHERE id=${providerId} AND tenant_id=${tenantId} FOR UPDATE`;
      const row = await tx.aiProviders.findFirst({ where: { id: providerId, tenantId } });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (row.version !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const disabling = row.enabled && body.enabled === false;
      const providerConfigurationChanged =
        body.baseUrl !== undefined ||
        body.enabled !== undefined ||
        body.timeoutSeconds !== undefined ||
        body.apiKey !== undefined;
      if (
        disabling &&
        !body.confirmAffected &&
        (await tx.aiFeatureConfigs.count({ where: { tenantId, providerId } }))
      )
        throw new BusinessError(409, 'CONFIRM_AFFECTED_REQUIRED');
      const next = await tx.aiProviders.update({
        where: { id: row.id },
        data: {
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.baseUrl === undefined ? {} : { baseUrl: body.baseUrl }),
          ...(body.enabled === undefined ? {} : { enabled: body.enabled }),
          ...(body.timeoutSeconds === undefined ? {} : { timeoutMs: body.timeoutSeconds * 1000 }),
          ...(body.apiKey ? this.runtime.encrypt(body.apiKey, tenantId, row.id) : {}),
          version: { increment: 1 },
        },
      });
      if (disabling || providerConfigurationChanged)
        await this.invalidate(tx, tenantId, { providerId });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'ai.provider.update',
        objectType: 'ai_provider',
        objectId: row.id,
        metadata: { enabled: next.enabled, keyReplaced: Boolean(body.apiKey) },
      });
      return this.providerView(tx, next);
    });
  }
  async deleteProvider(
    actor: Actor,
    tenantId: string,
    providerId: string,
    version: number,
    key: string,
  ) {
    await this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      await this.lockSettings(tx, tenantId, true);
      await idempotent(
        tx,
        {
          tenantId,
          userId: actor.userId,
          scope: 'ai.provider.delete',
          key,
          method: 'DELETE',
          path: `/tenants/${tenantId}/ai/providers/${providerId}`,
          body: { version },
        },
        z.object({ deleted: z.literal(true) }),
        async () => {
          await tx.$queryRaw`SELECT id FROM ai_providers WHERE id=${providerId} AND tenant_id=${tenantId} FOR UPDATE`;
          const row = await tx.aiProviders.findFirst({ where: { id: providerId, tenantId } });
          if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
          if (row.version !== version)
            throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
          if (await tx.aiFeatureConfigs.count({ where: { tenantId, providerId } }))
            throw new BusinessError(409, 'PROVIDER_IN_USE');
          await this.invalidate(tx, tenantId, { providerId });
          await tx.aiProviders.delete({ where: { id: providerId } });
          await writeAudit(tx, {
            tenantId,
            actorUserId: actor.userId,
            action: 'ai.provider.delete',
            objectType: 'ai_provider',
            objectId: providerId,
          });
          return { deleted: true as const };
        },
      );
    });
  }
  async getFeature(actor: Actor, tenantId: string, feature: AiFeature) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      return featureView(
        feature,
        await tx.aiFeatureConfigs.findUnique({
          where: { tenantId_feature: { tenantId, feature } },
        }),
      );
    });
  }
  async patchFeature(
    actor: Actor,
    tenantId: string,
    feature: AiFeature,
    body: z.infer<typeof featurePatchSchema>,
  ) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      if (body.promptTemplate !== undefined && body.promptTemplate !== null)
        validateTemplate(feature, body.promptTemplate);
      await this.lockSettings(tx, tenantId, true);
      const row = await tx.aiFeatureConfigs.findUnique({
        where: { tenantId_feature: { tenantId, feature } },
      });
      if ((row?.version ?? 0) !== body.version)
        throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
      const providerId =
        body.providerId === undefined ? (row?.providerId ?? null) : body.providerId;
      const model = body.model === undefined ? (row?.model ?? null) : body.model;
      const enabled = body.enabled ?? row?.enabled ?? false;
      // Template/temperature maintenance and disabling a feature must remain
      // possible when its existing model configuration is unavailable.
      const validateBinding =
        body.providerId !== undefined || body.model !== undefined || body.enabled === true;
      const validateBudget =
        validateBinding || body.contextTokens !== undefined || body.maxOutputTokens !== undefined;
      const contextTokens = body.contextTokens ?? row?.contextTokens ?? null;
      const maxOutputTokens = body.maxOutputTokens ?? row?.maxOutputTokens ?? 8192;
      const provider =
        providerId && validateBudget
          ? await tx.aiProviders.findFirst({ where: { id: providerId, tenantId } })
          : null;
      if (validateBinding && providerId && !provider)
        throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      if (validateBinding && enabled && (!provider?.enabled || !model))
        throw new BusinessError(409, 'AI_NOT_CONFIGURED');
      if (validateBudget) {
        if (provider) this.runtime.assertOrigin(provider.baseUrl);
        if (enabled && contextTokens === null) throw new BusinessError(409, 'AI_NOT_CONFIGURED');
        if (contextTokens !== null && maxOutputTokens >= contextTokens)
          throw new BusinessError(400, 'MODEL_OUTPUT_BUDGET_EXCEEDED');
      }
      const disabling = row?.enabled === true && body.enabled === false;
      const featureConfigurationChanged =
        body.enabled !== undefined ||
        body.providerId !== undefined ||
        body.model !== undefined ||
        body.temperature !== undefined ||
        body.contextTokens !== undefined ||
        body.maxOutputTokens !== undefined ||
        body.promptTemplate !== undefined;
      if (disabling && !body.confirmAffected)
        throw new BusinessError(409, 'CONFIRM_AFFECTED_REQUIRED');
      const data = {
        enabled,
        providerId,
        model,
        ...(body.temperature === undefined ? {} : { temperature: body.temperature }),
        ...(body.contextTokens === undefined ? {} : { contextTokens: body.contextTokens }),
        ...(body.maxOutputTokens === undefined ? {} : { maxOutputTokens: body.maxOutputTokens }),
        ...(body.promptTemplate === undefined ? {} : { promptTemplate: body.promptTemplate }),
        updatedBy: actor.userId,
      };
      const next = row
        ? await tx.aiFeatureConfigs.update({
            where: { id: row.id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.aiFeatureConfigs.create({
            data: { id: newId(), tenantId, feature, ...data, version: 1 },
          });
      if (disabling || featureConfigurationChanged)
        await this.invalidate(tx, tenantId, { feature });
      await writeAudit(tx, {
        tenantId,
        actorUserId: actor.userId,
        action: 'ai.feature.update',
        objectType: 'ai_feature',
        objectId: next.id,
        metadata: {
          feature,
          enabled: next.enabled,
          contextTokens: next.contextTokens,
          maxOutputTokens: next.maxOutputTokens,
          usesDefaultTemplate: next.promptTemplate === null,
        },
      });
      return featureView(feature, next);
    });
  }
  async template(actor: Actor, tenantId: string, feature: AiFeature) {
    const current = await this.getFeature(actor, tenantId, feature);
    return {
      feature,
      builtInTemplate: builtInTemplates[feature],
      effectiveTemplate: current.promptTemplate ?? builtInTemplates[feature],
      variables: [...templateVariables[feature]],
      readOnlyConstraints: constraintsFor(feature),
      isCustom: current.isCustom,
    };
  }
  async preview(actor: Actor, tenantId: string, feature: AiFeature, template: string) {
    await this.access.tenant(actor, tenantId, { manage: true });
    return {
      preview: previewTemplate(feature, template),
      usesVirtualData: true as const,
      callsProvider: false as const,
    };
  }
  async usage(actor: Actor, tenantId: string, query: z.infer<typeof usageQuerySchema>) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx, manage: true });
      const settings = await this.lockSettings(tx, tenantId);
      const rows = await tx.aiUsageMonthly.findMany({ where: { tenantId, month: query.month } });
      const total = rows.reduce((sum, row) => sum + row.totalTokens, 0n);
      return {
        month: query.month,
        items: rows
          .filter((row) => !query.feature || row.feature === query.feature)
          .map((row) => ({
            feature: row.feature,
            callCount: row.callCount,
            attemptCount: row.attemptCount,
            successCount: row.successCount,
            successfulCallCount: row.successfulCallCount,
            successRate: row.callCount ? row.successfulCallCount / row.callCount : null,
            promptTokens: row.promptTokens.toString(),
            completionTokens: row.completionTokens.toString(),
            totalTokens: row.totalTokens.toString(),
            estimatedTokens: row.estimatedTokens.toString(),
          })),
        organizationTotalTokens: total.toString(),
        monthlyQuota: settings.aiMonthlyQuota,
        remainingTokens: (BigInt(settings.aiMonthlyQuota) > total
          ? BigInt(settings.aiMonthlyQuota) - total
          : 0n
        ).toString(),
        quotaIsBillingHardLimit: false as const,
      };
    });
  }
  private unavailableReason(
    settings: TenantSettings,
    config: (AiFeatureConfigs & { providerIdRelation: AiProviders | null }) | undefined,
    usedTokens: bigint,
  ): string | null {
    if (!settings.aiEnabled) return 'AI_DISABLED';
    if (!config?.model || !config.providerId) return 'AI_NOT_CONFIGURED';
    if (!config.enabled) return 'AI_FEATURE_DISABLED';
    if (!config.providerIdRelation?.enabled) return 'AI_PROVIDER_DISABLED';
    if (!this.runtime.encryptionAvailable()) return 'AI_ENCRYPTION_UNAVAILABLE';
    if (usedTokens >= BigInt(settings.aiMonthlyQuota)) return 'AI_QUOTA_EXCEEDED';
    try {
      this.runtime.assertOrigin(config.providerIdRelation.baseUrl);
      if (config.contextTokens === null || config.maxOutputTokens >= config.contextTokens)
        return 'AI_NOT_CONFIGURED';
    } catch {
      return 'AI_CONFIGURATION_UNAVAILABLE';
    }
    return null;
  }

  async availability(actor: Actor, tenantId: string) {
    return this.transaction(async (tx) => {
      await this.access.tenant(actor, tenantId, { tx });
      const settings = await this.lockSettings(tx, tenantId);
      const configs = await tx.aiFeatureConfigs.findMany({
        where: { tenantId },
        include: { providerIdRelation: true },
      });
      const month = todayIn(settings.timezone).slice(0, 7);
      const used = await tx.aiUsageMonthly.aggregate({
        where: { tenantId, month },
        _sum: { totalTokens: true },
      });
      return {
        features: features.map((feature) => {
          const config = configs.find((item) => item.feature === feature);
          const reason = this.unavailableReason(settings, config, used._sum.totalTokens ?? 0n);
          return {
            feature,
            available: reason === null,
            reason,
            ...(feature === 'risk_advice'
              ? {
                  timeBasedAdviceAvailable:
                    reason === null && settings.allowTimeAggregationExternal,
                }
              : {}),
          };
        }),
      };
    });
  }
}
