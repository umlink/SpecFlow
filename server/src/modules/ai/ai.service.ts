import { aiRequestStatus, aiRequestStatusValues } from './ai-request-status.js';
import type { AiRequestStatus } from './ai-request-status.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type { AiRequests, AiAttempts } from '@prisma/client';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { requestHash } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { todayIn } from '../../common/utils/calendar.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AiRuntime } from '../../infrastructure/ai/ai-runtime.js';
import { AiProvider, AiProviderError } from '../../infrastructure/ai/ai-provider.js';
import type { ProviderCall, ProviderResult } from '../../infrastructure/ai/ai-provider.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { AiSettingsService } from './ai-settings.service.js';
import { builtInTemplates, modelInput, constraintsFor, templateVariables } from './templates.js';
import type { AiFeature } from './templates.js';
import type { connectionTestSchema } from './dto/ai.dto.js';
import { streamProgress } from './ai-stream-progress.js';

export type AiRequestView = {
  requestId: string;
  status: AiRequestStatus;
  errorCode?: string;
  reportId?: string;
  resultUnavailable?: boolean;
};
export type AiGenerateOptions<T> = {
  feature: AiFeature;
  projectId: string;
  key: string;
  params: Prisma.InputJsonObject;
  variables: Readonly<Record<string, string>>;
  outputSchema: z.ZodType<T>;
  outputInstructions: string;
  stream?: AiGenerationStream;
  sourceRequirementId?: string;
  sourceVersion?: number;
  usesTimeAggregation?: boolean;
  validateSource?: (tx: Prisma.TransactionClient) => Promise<void>;
  validatePreview?: (tx: Prisma.TransactionClient) => Promise<void>;
  prepare?: (tx: Prisma.TransactionClient, requestId: string) => Promise<void>;
  commit?: (
    tx: Prisma.TransactionClient,
    result: T,
    context: { requestId: string; model: string; providerName: string | null; generatedAt: Date },
  ) => Promise<void>;
};
export type AiGenerationStream = {
  signal: AbortSignal;
  started: (requestId: string) => Promise<void>;
  content: (content: string) => Promise<void>;
  hasPreview?: (content: string) => boolean;
  reset: () => Promise<void>;
};
export type AiGeneration<T> =
  | ({ replayed: true } & AiRequestView)
  | { replayed: false; requestId: string; status: Extract<AiRequestStatus, 'success'>; result: T };
type FrozenCall = Omit<ProviderCall, 'signal'> & { providerName: string | null };
type Prepared = { request: AiRequests; attempt: AiAttempts; call: FrozenCall };
const uint = z.number().int().nonnegative().max(4294967295);
const usageSchema = z.object({ promptTokens: uint, completionTokens: uint, totalTokens: uint });
const previewFlag = z.union([z.boolean(), z.number(), z.bigint()]).transform(Boolean);
const previewState = z.object({
  aiEnabled: previewFlag,
  allowTimeAggregationExternal: previewFlag,
  featureEnabled: previewFlag.nullable(),
  providerEnabled: previewFlag.nullable(),
  status: z.string(),
  deadlineAt: z.date(),
});

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private active = 0;
  private readonly activeTenants = new Map<string, number>();
  private recovering = false;
  private readonly cancellations = new Map<string, AbortController>();
  abortRequest(id: string) {
    this.cancellations.get(id)?.abort();
  }
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
    private readonly settings: AiSettingsService,
    private readonly runtime: AiRuntime,
    private readonly provider: AiProvider,
    private readonly config: ConfigService,
  ) {}

  private claim(tenantId: string): () => void {
    // Concurrent model calls are bounded by the upstream provider as much as
    // by us; two parallel requests per tenant keep team usage responsive.
    if (this.active >= 4 || (this.activeTenants.get(tenantId) ?? 0) >= 2)
      throw new BusinessError(429, commonErrorCodes.RATE_LIMITED);
    this.active++;
    this.activeTenants.set(tenantId, (this.activeTenants.get(tenantId) ?? 0) + 1);
    return () => {
      this.active--;
      const count = (this.activeTenants.get(tenantId) ?? 1) - 1;
      if (count) this.activeTenants.set(tenantId, count);
      else this.activeTenants.delete(tenantId);
    };
  }
  private validateKey(key: string) {
    if (typeof key !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(key))
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
  }
  private async lockRequest(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM ai_requests WHERE id=${id} FOR UPDATE`;
    return tx.aiRequests.findUniqueOrThrow({ where: { id } });
  }
  private async existing(
    tx: Prisma.TransactionClient,
    actor: Actor,
    tenantId: string,
    feature: string,
    key: string,
    paramsHash: string,
    projectId: string | null,
  ): Promise<AiRequestView | null> {
    const found = await tx.aiRequests.findUnique({
      where: {
        tenantId_userId_feature_requestKey: {
          tenantId,
          userId: actor.userId,
          feature,
          requestKey: key,
        },
      },
    });
    if (!found) return null;
    if (found.projectId !== projectId || requestHash(found.requestParamsJson) !== paramsHash)
      throw new BusinessError(409, 'IDEMPOTENCY_CONFLICT');
    return this.view(tx, await this.expire(tx, found));
  }
  private async expire(tx: Prisma.TransactionClient, request: AiRequests): Promise<AiRequests> {
    if (
      request.status === aiRequestStatusValues.processing &&
      request.deadlineAt.getTime() <= Date.now()
    ) {
      await tx.aiRequests.updateMany({
        where: {
          id: request.id,
          status: aiRequestStatusValues.processing,
          deadlineAt: { lte: new Date() },
        },
        data: {
          status: aiRequestStatusValues.failed,
          errorCode: 'AI_TIMEOUT',
          finishedAt: new Date(),
        },
      });
      return tx.aiRequests.findUniqueOrThrow({ where: { id: request.id } });
    }
    return request;
  }
  private async view(tx: Prisma.TransactionClient, row: AiRequests): Promise<AiRequestView> {
    const status = aiRequestStatus.parse(row.status);
    const output: AiRequestView = {
      requestId: row.id,
      status,
      ...(row.errorCode ? { errorCode: row.errorCode } : {}),
    };
    if (status === aiRequestStatusValues.success && row.feature === 'weekly_report') {
      const report = await tx.weeklyReports.findUnique({
        where: { aiRequestId: row.id },
        select: { id: true },
      });
      if (report) output.reportId = report.id;
      else output.resultUnavailable = true;
    }
    if (
      status === aiRequestStatusValues.success &&
      ['breakdown', 'risk_advice'].includes(row.feature)
    )
      output.resultUnavailable = true;
    if (
      status === aiRequestStatusValues.success &&
      [
        'test_case_generation',
        'test_case_impact_analysis',
        'test_case_increment_generation',
      ].includes(row.feature)
    )
      output.resultUnavailable = row.responseJson === null;
    return output;
  }
  async request(
    actor: Actor,
    tenantId: string,
    projectId: string,
    lookup: { id?: string; key?: string; feature: AiFeature },
  ): Promise<AiRequestView> {
    return this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      if ((!lookup.id && !lookup.key) || (lookup.id && lookup.key))
        throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
      const row = await tx.aiRequests.findFirst({
        where: {
          ...(lookup.id ? { id: lookup.id } : { requestKey: lookup.key }),
          tenantId,
          userId: actor.userId,
          projectId,
          feature: lookup.feature,
        },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      return this.view(tx, await this.expire(tx, row));
    });
  }
  async cancel(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requestId: string,
    feature: AiFeature,
  ) {
    await this.settings.transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      const row = await tx.aiRequests.findFirst({
        where: { id: requestId, tenantId, projectId, userId: actor.userId, feature },
      });
      if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
      await tx.aiRequests.updateMany({
        where: { id: row.id, status: aiRequestStatusValues.processing },
        data: {
          status: aiRequestStatusValues.invalid,
          errorCode: 'AI_CANCELLED',
          finishedAt: new Date(),
        },
      });
    });
    this.abortRequest(requestId);
    return this.request(actor, tenantId, projectId, { id: requestId, feature });
  }
  private async quota(
    tx: Prisma.TransactionClient,
    tenantId: string,
    month: string,
    quota: number,
  ) {
    const aggregate = await tx.aiUsageMonthly.aggregate({
      where: { tenantId, month },
      _sum: { totalTokens: true },
    });
    if ((aggregate._sum.totalTokens ?? 0n) >= BigInt(quota))
      throw new BusinessError(429, 'AI_QUOTA_EXCEEDED');
  }
  private async monthly(
    tx: Prisma.TransactionClient,
    tenantId: string,
    month: string,
    feature: string,
    increments: {
      callCount?: number;
      attemptCount?: number;
      successCount?: number;
      successfulCallCount?: number;
      promptTokens?: bigint;
      completionTokens?: bigint;
      totalTokens?: bigint;
      estimatedTokens?: bigint;
    },
  ) {
    const defaults = {
      callCount: 0,
      attemptCount: 0,
      successCount: 0,
      successfulCallCount: 0,
      promptTokens: 0n,
      completionTokens: 0n,
      totalTokens: 0n,
      estimatedTokens: 0n,
    };
    await tx.aiUsageMonthly.upsert({
      where: { tenantId_month_feature: { tenantId, month, feature } },
      create: { tenantId, month, feature, ...defaults, ...increments },
      update: Object.fromEntries(
        Object.entries(increments).map(([key, value]) => [key, { increment: value }]),
      ),
    });
  }
  private async attempt(
    tx: Prisma.TransactionClient,
    request: AiRequests,
    call: FrozenCall,
    timezone: string,
    number: number,
  ): Promise<AiAttempts> {
    const now = new Date();
    const usageMonth = todayIn(timezone, now).slice(0, 7);
    const estimatedInputTokens = Buffer.byteLength(call.system + call.input, 'utf8') + 512;
    const row = await tx.aiAttempts.create({
      data: {
        id: newId(),
        tenantId: request.tenantId,
        aiRequestId: request.id,
        feature: request.feature,
        usageMonth,
        usageTimezone: timezone,
        estimatedInputTokens,
        outputBudgetTokens: call.maxOutputTokens,
        providerId: request.providerId,
        providerLabel: request.feature === 'connection_test' ? 'Connection test' : null,
        attemptNo: number,
        status: aiRequestStatusValues.processing,
        startedAt: now,
      },
    });
    await this.monthly(tx, request.tenantId, usageMonth, request.feature, { attemptCount: 1 });
    return row;
  }
  private async valid(
    tx: Prisma.TransactionClient,
    actor: Actor,
    request: AiRequests,
    validateSource?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<string> {
    if (request.projectId)
      await this.access.project(actor, request.tenantId, request.projectId, { tx, write: true });
    else await this.access.tenant(actor, request.tenantId, { tx, manage: true });
    const settings = await this.settings.lockSettings(tx, request.tenantId);
    if (request.feature !== 'connection_test') {
      if (!settings.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
      if (request.usesTimeAggregation && !settings.allowTimeAggregationExternal)
        throw new BusinessError(409, 'AI_TIME_EXTERNAL_DISABLED');
      const feature = await tx.aiFeatureConfigs.findFirst({
        where: { id: request.featureConfigId ?? '', tenantId: request.tenantId, enabled: true },
      });
      if (!feature) throw new BusinessError(409, 'AI_FEATURE_DISABLED');
    }
    if (request.providerId) {
      const provider = await tx.aiProviders.findFirst({
        where: {
          id: request.providerId,
          tenantId: request.tenantId,
          ...(request.feature === 'connection_test' ? {} : { enabled: true }),
        },
      });
      if (!provider) throw new BusinessError(409, 'AI_PROVIDER_DISABLED');
    }
    if (validateSource) await validateSource(tx);
    return settings.timezone;
  }
  /** Previews only read current state; commit retains the protected validation above. */
  private async validPreview(
    tx: Prisma.TransactionClient,
    actor: Actor,
    request: AiRequests,
    validateSource?: (tx: Prisma.TransactionClient) => Promise<void>,
  ) {
    if (!request.projectId) {
      await this.valid(tx, actor, request, validateSource);
      const state = await tx.aiRequests.findUniqueOrThrow({ where: { id: request.id } });
      if (
        state.status !== aiRequestStatusValues.processing ||
        state.deadlineAt.getTime() <= Date.now()
      )
        throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
      return;
    }
    const scope = await this.access.project(actor, request.tenantId, request.projectId, { tx });
    if (scope.project.status !== 'active') throw new BusinessError(409, 'PROJECT_ARCHIVED');
    const [state] = z.array(previewState).parse(
      await tx.$queryRaw`
      SELECT s.ai_enabled AS aiEnabled, s.allow_time_aggregation_external AS allowTimeAggregationExternal,
        f.enabled AS featureEnabled, p.enabled AS providerEnabled, r.status, r.deadline_at AS deadlineAt
      FROM tenant_settings s
      JOIN ai_requests r ON r.id=${request.id} AND r.tenant_id=s.tenant_id AND r.user_id=${actor.userId}
        AND r.project_id=${request.projectId}
      LEFT JOIN ai_feature_configs f ON f.id=${request.featureConfigId ?? ''} AND f.tenant_id=s.tenant_id
      LEFT JOIN ai_providers p ON p.id=${request.providerId ?? ''} AND p.tenant_id=s.tenant_id
      WHERE s.tenant_id=${request.tenantId}`,
    );
    if (!state) throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
    if (!state.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
    if (request.usesTimeAggregation && !state.allowTimeAggregationExternal)
      throw new BusinessError(409, 'AI_TIME_EXTERNAL_DISABLED');
    if (!state.featureEnabled) throw new BusinessError(409, 'AI_FEATURE_DISABLED');
    if (request.providerId && !state.providerEnabled)
      throw new BusinessError(409, 'AI_PROVIDER_DISABLED');
    if (
      state.status !== aiRequestStatusValues.processing ||
      state.deadlineAt.getTime() <= Date.now()
    )
      throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
    if (validateSource) await validateSource(tx);
  }
  async generate<T>(
    actor: Actor,
    tenantId: string,
    options: AiGenerateOptions<T>,
  ): Promise<AiGeneration<T>> {
    options.stream?.signal.throwIfAborted();
    this.validateKey(options.key);
    const allowed = templateVariables[options.feature];
    if (Object.keys(options.variables).some((key) => !allowed.includes(key)))
      throw new BusinessError(400, 'AI_INPUT_NOT_ALLOWED');
    const params = z.record(z.string(), z.json()).parse(options.params);
    const permittedParams =
      options.feature === 'requirement_analysis'
        ? [
            'projectId',
            'sourceRequirementId',
            'sourceVersion',
            'conversationId',
            'inputHash',
            'sourceSnapshot',
            'questionHash',
            'contextHash',
            'conversationVersion',
          ]
        : options.feature === 'breakdown'
          ? [
              'projectId',
              'sourceRequirementId',
              'sourceVersion',
              'confirmCompletedRequirement',
              'sourceSnapshot',
              'historyHash',
              'inputHash',
              'conversationId',
              'conversationVersion',
              'questionHash',
              'contextHash',
            ]
          : [
                'test_case_generation',
                'test_case_impact_analysis',
                'test_case_increment_generation',
              ].includes(options.feature)
            ? [
                'projectId',
                'sourceRequirementId',
                'sourceVersion',
                'sourceSnapshot',
                'phase',
                'analysisRequestId',
              ]
            : options.feature === 'weekly_report'
              ? ['projectId', 'periodStart', 'periodEnd']
              : ['projectId', 'riskType', 'subjectId', 'dataAsOf'];
    if (Object.keys(params).some((key) => !permittedParams.includes(key)))
      throw new BusinessError(400, 'AI_INPUT_NOT_ALLOWED');
    const normalizedParams = {
      ...params,
      projectId: options.projectId,
      ...(options.sourceRequirementId ? { sourceRequirementId: options.sourceRequirementId } : {}),
      ...(options.sourceVersion === undefined ? {} : { sourceVersion: options.sourceVersion }),
    };
    const paramsHash = requestHash(normalizedParams);
    let release: (() => void) | undefined;
    let activeRequestId: string | undefined;
    try {
      let prepared: Prepared | AiRequestView;
      try {
        prepared = await this.settings.transaction(
          async (tx): Promise<Prepared | AiRequestView> => {
            await this.access.project(actor, tenantId, options.projectId, { tx, write: true });
            const replay = await this.existing(
              tx,
              actor,
              tenantId,
              options.feature,
              options.key,
              paramsHash,
              options.projectId,
            );
            if (replay) return replay;
            const settings = await this.settings.lockSettings(tx, tenantId);
            if (!settings.aiEnabled) throw new BusinessError(409, 'AI_DISABLED');
            if (options.usesTimeAggregation && !settings.allowTimeAggregationExternal)
              throw new BusinessError(409, 'AI_TIME_EXTERNAL_DISABLED');
            const feature = await tx.aiFeatureConfigs.findUnique({
              where: { tenantId_feature: { tenantId, feature: options.feature } },
            });
            if (!feature?.enabled || !feature.model || !feature.providerId)
              throw new BusinessError(409, 'AI_FEATURE_DISABLED');
            const provider = await tx.aiProviders.findFirst({
              where: { id: feature.providerId, tenantId, enabled: true },
            });
            if (!provider) throw new BusinessError(409, 'AI_PROVIDER_DISABLED');
            this.runtime.assertOrigin(provider.baseUrl);
            if (feature.contextTokens === null) throw new BusinessError(409, 'AI_NOT_CONFIGURED');
            const system =
              constraintsFor(options.feature) +
              '\n' +
              options.outputInstructions +
              (options.feature.startsWith('test_case')
                ? `\n本次输出总预算为 ${feature.maxOutputTokens} tokens。请按预算控制建议数量、步骤数量及文字长度，优先保证 JSON 完整；不必一次列尽全部场景，可在后续增量分析中补充。`
                : '');
            const boundedSystem =
              system +
              (['test_case_generation', 'test_case_increment_generation'].includes(options.feature)
                ? `\n本批最多输出 ${Math.max(1, Math.min(30, Math.floor(feature.maxOutputTokens / 1200)))} 条建议，每条最多 3 个简洁步骤，reason 不超过 60 字，来源只列最相关项。覆盖不全时优先关键场景；严禁因列举过多场景截断 JSON。`
                : '');
            const input = modelInput(
              options.feature,
              feature.promptTemplate ?? builtInTemplates[options.feature],
              options.variables,
            );
            if (
              Buffer.byteLength(boundedSystem + input, 'utf8') + 512 + feature.maxOutputTokens >
              feature.contextTokens
            )
              throw new BusinessError(400, 'AI_INPUT_TOO_LARGE');
            if (options.validateSource) await options.validateSource(tx);
            const requestMonth = todayIn(settings.timezone).slice(0, 7);
            await this.quota(tx, tenantId, requestMonth, settings.aiMonthlyQuota);
            const call: FrozenCall = {
              baseUrl: provider.baseUrl,
              providerName: provider.name,
              apiKey: this.runtime.decrypt(provider, tenantId, provider.id),
              model: feature.model,
              temperature: feature.temperature?.toNumber() ?? null,
              maxOutputTokens: feature.maxOutputTokens,
              // 全部特征都经 JSON.parse + schema 校验消费输出，统一启用 JSON 模式；
              // provider 层只对 DeepSeek 官方 API/模型实际下发 thinking 禁用与
              // response_format，其它 provider 收到此标记不改变行为。
              outputMode: 'json' as const,
              timeoutMs: provider.timeoutMs,
              system: boundedSystem,
              input,
            };
            options.stream?.signal.throwIfAborted();
            const request = await tx.aiRequests.create({
              data: {
                id: newId(),
                tenantId,
                userId: actor.userId,
                projectId: options.projectId,
                sourceRequirementId: options.sourceRequirementId ?? null,
                sourceVersion: options.sourceVersion ?? null,
                feature: options.feature,
                requestKey: options.key,
                requestParamsJson: normalizedParams,
                requestMonth,
                usesTimeAggregation: options.usesTimeAggregation ?? false,
                status: aiRequestStatusValues.processing,
                inputHash: requestHash({ system: boundedSystem, input }),
                providerId: provider.id,
                featureConfigId: feature.id,
                model: feature.model,
                deadlineAt: new Date(Date.now() + provider.timeoutMs * 2 + 5000),
                startedAt: new Date(),
              },
            });
            await options.prepare?.(tx, request.id);
            release = this.claim(tenantId);
            await this.monthly(tx, tenantId, requestMonth, options.feature, { callCount: 1 });
            return {
              request,
              call,
              attempt: await this.attempt(tx, request, call, settings.timezone, 1),
            };
          },
        );
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
          throw error;
        const replay = await this.settings.transaction(async (tx) => {
          await this.access.project(actor, tenantId, options.projectId, { tx, write: true });
          return this.existing(
            tx,
            actor,
            tenantId,
            options.feature,
            options.key,
            paramsHash,
            options.projectId,
          );
        });
        if (!replay) throw error;
        return { ...replay, replayed: true };
      }
      if (!('request' in prepared)) return { ...prepared, replayed: true };
      activeRequestId = prepared.request.id;
      this.cancellations.set(activeRequestId, new AbortController());
      const generated = await this.run(
        prepared,
        actor,
        options.outputSchema,
        options.validateSource,
        options.commit,
        options.stream,
        options.validatePreview,
      );
      return {
        requestId: prepared.request.id,
        status: aiRequestStatusValues.success,
        replayed: false,
        result: generated,
      };
    } finally {
      if (activeRequestId) this.cancellations.delete(activeRequestId);
      release?.();
    }
  }
  private async settle(
    attempt: AiAttempts,
    result: ProviderResult | null,
    errorCode: string | null,
    latencyMs: number,
    httpStatus: number | null = null,
  ) {
    await this.settings.transaction(async (tx) => {
      await this.lockRequest(tx, attempt.aiRequestId);
      const usage = result?.usage
        ? usageSchema.parse(result.usage)
        : {
            promptTokens: attempt.estimatedInputTokens,
            completionTokens: attempt.outputBudgetTokens,
            totalTokens: attempt.estimatedInputTokens + attempt.outputBudgetTokens,
          };
      const changed = await tx.aiAttempts.updateMany({
        where: { id: attempt.id, status: aiRequestStatusValues.processing, finishedAt: null },
        data: {
          status: errorCode ? 'failed' : 'success',
          finishedAt: new Date(),
          httpStatus: result?.httpStatus ?? httpStatus,
          latencyMs,
          promptTokens: usage.promptTokens,
          completionTokens: usage.completionTokens,
          totalTokens: usage.totalTokens,
          estimatedUsage: !result?.usage,
          errorCode,
        },
      });
      if (!changed.count) return;
      await this.monthly(tx, attempt.tenantId, attempt.usageMonth, attempt.feature, {
        promptTokens: BigInt(usage.promptTokens),
        completionTokens: BigInt(usage.completionTokens),
        totalTokens: BigInt(usage.totalTokens),
        estimatedTokens: result?.usage ? 0n : BigInt(usage.totalTokens),
        successCount: errorCode ? 0 : 1,
      });
    });
  }
  private operationError(status: number, code: string, aiRequestId: string) {
    return new HttpException(
      { code, aiRequestId, detail: 'The AI operation could not be completed.' },
      status,
    );
  }
  private async fail(request: AiRequests, code: string, invalid = false) {
    await this.db.aiRequests.updateMany({
      where: { id: request.id, status: aiRequestStatusValues.processing },
      data: { status: invalid ? 'invalid' : 'failed', errorCode: code, finishedAt: new Date() },
    });
  }
  /** Keep the failing stage and paths for diagnosis, never the model text or input values. */
  private async outputFailure(request: AiRequests, diagnostic: Prisma.InputJsonObject) {
    if (!request.feature.startsWith('test_case')) return;
    this.logger.warn({ event: 'ai_output_invalid', aiRequestId: request.id, diagnostic });
    try {
      await this.db.aiRequests.updateMany({
        where: { id: request.id, status: aiRequestStatusValues.processing },
        data: { responseJson: { validationFailure: diagnostic } },
      });
    } catch {
      this.logger.warn({ event: 'ai_validation_diagnostic_unavailable', aiRequestId: request.id });
    }
  }

  private async run<T>(
    prepared: Prepared,
    actor: Actor,
    schema: z.ZodType<T>,
    validateSource?: (tx: Prisma.TransactionClient) => Promise<void>,
    commit?: AiGenerateOptions<T>['commit'],
    stream?: AiGenerationStream,
    validatePreview?: AiGenerateOptions<T>['validatePreview'],
  ): Promise<T> {
    let attempt = prepared.attempt;
    for (let number = 1; number <= 2; number++) {
      const started = Date.now();
      let result: ProviderResult | null = null;
      let parsed: T;
      try {
        stream?.signal.throwIfAborted();
        if (number === 1) await stream?.started(prepared.request.id);
        else await stream?.reset();
        const remaining = prepared.request.deadlineAt.getTime() - Date.now();
        if (remaining <= 0) throw new AiProviderError('AI_TIMEOUT', false);
        const progress = stream
          ? streamProgress(stream, async () => {
              await this.settings.transaction(async (tx) => {
                await this.validPreview(
                  tx,
                  actor,
                  prepared.request,
                  validatePreview ?? validateSource,
                );
              });
            })
          : undefined;
        try {
          result = await this.provider.complete(
            {
              ...prepared.call,
              timeoutMs: Math.min(prepared.call.timeoutMs, remaining),
              signal: AbortSignal.any([
                AbortSignal.timeout(Math.min(prepared.call.timeoutMs, remaining)),
                ...(stream ? [stream.signal] : []),
                ...(this.cancellations.get(prepared.request.id)
                  ? [this.cancellations.get(prepared.request.id)?.signal].filter(
                      (signal): signal is AbortSignal => Boolean(signal),
                    )
                  : []),
              ]),
            },
            progress?.content,
          );
        } finally {
          await progress?.flush();
        }
        stream?.signal.throwIfAborted();
        let json: unknown;
        try {
          json = JSON.parse(result.content);
        } catch {
          await this.outputFailure(prepared.request, {
            stage: 'json',
            reason: result.content.length ? 'invalid_json' : 'empty_content',
            outputCharacters: result.content.length,
            completionTokens: result.usage?.completionTokens ?? null,
            outputBudgetTokens: prepared.call.maxOutputTokens,
          });
          throw new AiProviderError('AI_OUTPUT_INVALID', false, 200);
        }
        const checked = schema.safeParse(json);
        if (!checked.success) {
          await this.outputFailure(prepared.request, {
            stage: 'schema',
            issues: checked.error.issues.slice(0, 20).map((issue) => ({
              path: issue.path.map(String).join('.').slice(0, 200),
              code: issue.code,
            })),
          });
          throw new AiProviderError('AI_OUTPUT_INVALID', false, 200);
        }
        parsed = checked.data;
        await this.settle(attempt, result, null, Date.now() - started);
      } catch (error) {
        if (stream?.signal.aborted || error instanceof HttpException) {
          const code = stream?.signal.aborted
            ? 'AI_CANCELLED'
            : z
                .object({ code: z.string() })
                .parse(error instanceof HttpException ? error.getResponse() : {}).code;
          await this.settle(attempt, result, code, Date.now() - started);
          await this.fail(prepared.request, code, true);
          throw this.operationError(
            error instanceof HttpException ? error.getStatus() : 409,
            code,
            prepared.request.id,
          );
        }
        const failure =
          error instanceof AiProviderError ? error : new AiProviderError('UPSTREAM_ERROR', false);
        await this.settle(attempt, result, failure.code, Date.now() - started, failure.httpStatus);
        if (failure.retryable && number < 2 && prepared.request.deadlineAt.getTime() > Date.now()) {
          try {
            attempt = await this.settings.transaction(async (tx) => {
              const timezone = await this.valid(tx, actor, prepared.request, validateSource);
              const row = await this.lockRequest(tx, prepared.request.id);
              if (
                row.status !== aiRequestStatusValues.processing ||
                row.deadlineAt.getTime() <= Date.now()
              )
                throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
              return this.attempt(tx, row, prepared.call, timezone, 2);
            });
            continue;
          } catch {
            await this.fail(prepared.request, 'AI_REQUEST_INVALIDATED', true);
            throw this.operationError(409, 'AI_REQUEST_INVALIDATED', prepared.request.id);
          }
        }
        await this.fail(prepared.request, failure.code);
        throw this.operationError(
          failure.code === 'AI_TIMEOUT' ? 504 : 502,
          failure.code,
          prepared.request.id,
        );
      }
      try {
        stream?.signal.throwIfAborted();
        if (prepared.request.deadlineAt.getTime() <= Date.now())
          throw this.operationError(504, 'AI_TIMEOUT', prepared.request.id);
        await this.settings.transaction(async (tx) => {
          await this.valid(tx, actor, prepared.request, validateSource);
          const row = await this.lockRequest(tx, prepared.request.id);
          if (row.status !== aiRequestStatusValues.processing)
            throw new BusinessError(409, 'AI_REQUEST_INVALIDATED');
          stream?.signal.throwIfAborted();
          if (row.deadlineAt.getTime() <= Date.now())
            throw this.operationError(504, 'AI_TIMEOUT', row.id);
          const generatedAt = new Date();
          if (commit)
            await commit(tx, parsed, {
              requestId: row.id,
              model: prepared.call.model,
              providerName: prepared.call.providerName,
              generatedAt,
            });
          const finishedAt = new Date();
          stream?.signal.throwIfAborted();
          const committed = await tx.aiRequests.updateMany({
            where: {
              id: row.id,
              status: aiRequestStatusValues.processing,
              deadlineAt: { gt: finishedAt },
            },
            data: { status: aiRequestStatusValues.success, errorCode: null, finishedAt },
          });
          if (committed.count !== 1) throw this.operationError(504, 'AI_TIMEOUT', row.id);
          await this.monthly(tx, row.tenantId, row.requestMonth, row.feature, {
            successfulCallCount: 1,
          });
        });
        return parsed;
      } catch (error) {
        const code = stream?.signal.aborted
          ? 'AI_CANCELLED'
          : error instanceof HttpException
            ? z.object({ code: z.string() }).parse(error.getResponse()).code
            : 'AI_REQUEST_INVALIDATED';
        if (code === 'AI_OUTPUT_INVALID' && error instanceof HttpException) {
          const response = z.object({ detail: z.string().optional() }).parse(error.getResponse());
          await this.outputFailure(prepared.request, {
            stage: 'source',
            reason: response.detail ?? 'Output source validation failed.',
          });
        }
        await this.fail(prepared.request, code, code !== 'AI_TIMEOUT');
        if (stream?.signal.aborted) throw this.operationError(409, code, prepared.request.id);
        if (error instanceof HttpException)
          throw this.operationError(error.getStatus(), code, prepared.request.id);
        throw error;
      }
    }
    throw new BusinessError(502, 'UPSTREAM_ERROR');
  }
  async connectionTest(
    actor: Actor,
    tenantId: string,
    body: z.infer<typeof connectionTestSchema>,
    key: string,
  ) {
    this.validateKey(key);
    // Candidate secret is represented only by an irreversible digest, never persisted.
    const params = {
      providerId: body.providerId ?? null,
      version: body.version ?? null,
      candidateBaseUrl: body.candidateBaseUrl ?? null,
      candidateKeyHash:
        body.candidateApiKey === undefined ? null : requestHash(body.candidateApiKey),
      model: body.model,
      timeoutSeconds: body.timeoutSeconds,
    };
    const paramsHash = requestHash(params);
    let release: (() => void) | undefined;
    let prepared: Prepared | AiRequestView;
    try {
      try {
        prepared = await this.settings.transaction(async (tx) => {
          await this.access.tenant(actor, tenantId, { tx, manage: true });
          const replay = await this.existing(
            tx,
            actor,
            tenantId,
            'connection_test',
            key,
            paramsHash,
            null,
          );
          if (replay) return replay;
          const settings = await this.settings.lockSettings(tx, tenantId);
          let baseUrl = body.candidateBaseUrl ?? '';
          let apiKey = body.candidateApiKey ?? '';
          let providerId: string | null = null;
          let timeoutMs = body.timeoutSeconds * 1000;
          if (body.providerId) {
            const provider = await tx.aiProviders.findFirst({
              where: { id: body.providerId, tenantId },
            });
            if (!provider) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
            if (provider.version !== body.version)
              throw new BusinessError(409, commonErrorCodes.VERSION_CONFLICT);
            baseUrl = provider.baseUrl;
            apiKey = this.runtime.decrypt(provider, tenantId, provider.id);
            providerId = provider.id;
            timeoutMs = Math.min(timeoutMs, provider.timeoutMs);
          }
          this.runtime.assertOrigin(baseUrl);
          const call: FrozenCall = {
            baseUrl,
            providerName: 'Connection test',
            apiKey,
            model: body.model,
            temperature: null,
            maxOutputTokens: 32,
            timeoutMs,
            system:
              'Return a JSON object with a single boolean field ok set to true. Do not use tools.',
            input: 'Connection test. Return {"ok":true}.',
          };
          const month = todayIn(settings.timezone).slice(0, 7);
          await this.quota(tx, tenantId, month, settings.aiMonthlyQuota);
          const request = await tx.aiRequests.create({
            data: {
              id: newId(),
              tenantId,
              userId: actor.userId,
              feature: 'connection_test',
              requestKey: key,
              requestParamsJson: params,
              requestMonth: month,
              status: aiRequestStatusValues.processing,
              inputHash: requestHash({ system: call.system, input: call.input }),
              providerId,
              model: call.model,
              deadlineAt: new Date(Date.now() + timeoutMs * 2 + 5000),
              startedAt: new Date(),
            },
          });
          release = this.claim(tenantId);
          await this.monthly(tx, tenantId, month, 'connection_test', { callCount: 1 });
          return {
            request,
            call,
            attempt: await this.attempt(tx, request, call, settings.timezone, 1),
          };
        });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
          throw error;
        const replay = await this.settings.transaction(async (tx) => {
          await this.access.tenant(actor, tenantId, { tx, manage: true });
          return this.existing(tx, actor, tenantId, 'connection_test', key, paramsHash, null);
        });
        if (!replay) throw error;
        prepared = replay;
      }
      if (!('request' in prepared)) {
        if (
          prepared.status === aiRequestStatusValues.failed ||
          prepared.status === aiRequestStatusValues.invalid
        )
          throw this.operationError(
            prepared.status === aiRequestStatusValues.invalid
              ? 409
              : prepared.errorCode === 'AI_TIMEOUT'
                ? 504
                : 502,
            prepared.errorCode ?? 'AI_REQUEST_INVALIDATED',
            prepared.requestId,
          );
        return {
          requestId: prepared.requestId,
          status: prepared.status,
          latencyMs: null,
          errorCode: prepared.errorCode ?? null,
        };
      }
      const started = Date.now();
      await this.run(prepared, actor, z.object({ ok: z.literal(true) }));
      return {
        requestId: prepared.request.id,
        status: aiRequestStatusValues.success,
        latencyMs: Date.now() - started,
        errorCode: null,
      };
    } finally {
      release?.();
    }
  }
  @Interval(10000)
  async recoverExpired(): Promise<void> {
    if (this.config.get<unknown>('NODE_ENV') === 'test' || this.recovering) return;
    this.recovering = true;
    try {
      await this.recover();
    } catch (error) {
      this.logger.warn({
        event: 'ai.recovery.failed',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      });
    } finally {
      this.recovering = false;
    }
  }
  async recover(limit = 100, tenantId?: string): Promise<number> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION);
    const now = new Date();
    // Separate active-state indexes avoid rescanning immutable success history.
    const requests = await this.db.aiRequests.findMany({
      where: {
        status: aiRequestStatusValues.processing,
        deadlineAt: { lte: now },
        ...(tenantId ? { tenantId } : {}),
      },
      orderBy: { deadlineAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    const pending = await this.db.aiAttempts.findMany({
      where: {
        status: aiRequestStatusValues.processing,
        finishedAt: null,
        aiRequestIdRelation: { deadlineAt: { lte: now } },
        ...(tenantId ? { tenantId } : {}),
      },
      orderBy: { startedAt: 'asc' },
      take: limit,
      select: { aiRequestId: true },
    });
    const ids = [
      ...new Set([...requests.map((row) => row.id), ...pending.map((row) => row.aiRequestId)]),
    ].slice(0, limit);
    for (const id of ids) {
      await this.settings.transaction(async (tx) => {
        const row = await this.lockRequest(tx, id);
        await this.expire(tx, row);
      });
      const attempts = await this.db.aiAttempts.findMany({
        where: {
          aiRequestId: id,
          status: aiRequestStatusValues.processing,
          finishedAt: null,
        },
      });
      for (const attempt of attempts)
        await this.settle(
          attempt,
          null,
          'AI_INTERRUPTED',
          Math.max(0, Date.now() - attempt.startedAt.getTime()),
        );
    }
    return ids.length;
  }
}
