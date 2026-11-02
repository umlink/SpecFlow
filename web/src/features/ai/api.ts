import { riskAdviceStreamSchema, riskAdviceRequestSchema } from './schemas';
import { z } from 'zod';
import {
  apiClient,
  apiError,
  expectApi,
  readApi,
  idempotentWriteApi,
  writeApi,
  streamWriteApi,
  streamOperationError,
} from '@/lib/api/client';
import {
  aiFeatureConfigSchema,
  breakdownResultSchema,
  riskAdviceSchema,
  aiProviderSchema,
  aiProviderListSchema,
  aiSettingsSchema,
  aiTemplateSchema,
  aiTemplatePreviewSchema,
  aiUsageSchema,
  connectionTestResultSchema,
  breakdownRequestSchema,
  breakdownStreamSchema,
} from './schemas';
import type {
  AiFeatureConfig,
  BreakdownDraft,
  BreakdownMessage,
  BreakdownResult,
  RiskAdvice,
  AiFeature,
  AiSettings,
  AiTemplate,
  AiUsage,
  AiProvider,
  AiProviderList,
  ConnectionTestResult,
  ProviderForm,
} from './schemas';

const settingsPath = '/api/tenants/{tenantId}/ai/settings' as const;
const idempotency = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });
export function getAiSettings(tenantId: string, signal: AbortSignal): Promise<AiSettings> {
  return readApi(
    () => apiClient.GET(settingsPath, { params: { path: { tenantId } }, signal }),
    aiSettingsSchema,
  );
}
export async function updateAiSettings(
  tenantId: string,
  settings: AiSettings,
  values: Partial<
    Pick<AiSettings, 'aiEnabled' | 'allowTimeAggregationExternal' | 'aiMonthlyQuota'>
  >,
): Promise<AiSettings> {
  const result = await apiClient.PATCH(settingsPath, {
    params: { path: { tenantId } },
    body: { version: settings.version, confirmAffected: true, ...values },
  });
  return expectApi(result, aiSettingsSchema);
}
export function listAiProviders(tenantId: string, signal: AbortSignal): Promise<AiProviderList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/ai/providers', {
        params: { path: { tenantId }, query: { offset: 0, limit: 100 } },
        signal,
      }),
    aiProviderListSchema,
  );
}
export async function createAiProvider(
  tenantId: string,
  values: ProviderForm,
): Promise<AiProvider> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/ai/providers', {
    params: { path: { tenantId }, header: idempotency(crypto.randomUUID()) },
    body: {
      name: values.name.trim(),
      baseUrl: values.baseUrl.trim(),
      apiKey: values.apiKey.trim(),
      timeoutSeconds: values.timeoutSeconds,
      enabled: values.enabled,
    },
  });
  return expectApi(result, aiProviderSchema);
}
export async function updateAiProvider(
  tenantId: string,
  provider: AiProvider,
  values: Partial<ProviderForm>,
): Promise<AiProvider> {
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/ai/providers/{providerId}', {
    params: { path: { tenantId, providerId: provider.id } },
    body: {
      version: provider.version,
      confirmAffected: true,
      ...(values.name === undefined ? {} : { name: values.name.trim() }),
      ...(values.baseUrl === undefined ? {} : { baseUrl: values.baseUrl.trim() }),
      // An empty key keeps the stored secret; only send it when the operator typed one.
      ...(values.apiKey ? { apiKey: values.apiKey.trim() } : {}),
      ...(values.timeoutSeconds === undefined ? {} : { timeoutSeconds: values.timeoutSeconds }),
      ...(values.enabled === undefined ? {} : { enabled: values.enabled }),
    },
  });
  return expectApi(result, aiProviderSchema);
}
export async function deleteAiProvider(
  tenantId: string,
  providerId: string,
  version: number,
): Promise<void> {
  const result = await apiClient.DELETE('/api/tenants/{tenantId}/ai/providers/{providerId}', {
    params: {
      path: { tenantId, providerId },
      query: { version },
      header: idempotency(crypto.randomUUID()),
    },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export async function testAiConnection(
  tenantId: string,
  input: { providerId: string; version: number; model: string; timeoutSeconds: number },
): Promise<ConnectionTestResult> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/ai/connection-tests', {
    params: { path: { tenantId }, header: idempotency(crypto.randomUUID()) },
    body: input,
  });
  return expectApi(result, connectionTestResultSchema);
}
export function getAiFeature(
  tenantId: string,
  feature: AiFeature,
  signal: AbortSignal,
): Promise<AiFeatureConfig> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/ai/features/{feature}', {
        params: { path: { tenantId, feature } },
        signal,
      }),
    aiFeatureConfigSchema,
  );
}
export async function updateAiFeature(
  tenantId: string,
  config: AiFeatureConfig,
  values: Partial<{
    enabled: boolean;
    providerId: string | null;
    model: string | null;
    temperature: number | null;
    contextTokens: number;
    maxOutputTokens: number;
    promptTemplate: string | null;
  }>,
): Promise<AiFeatureConfig> {
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/ai/features/{feature}', {
    params: { path: { tenantId, feature: config.feature } },
    body: { version: config.version, confirmAffected: true, ...values },
  });
  return expectApi(result, aiFeatureConfigSchema);
}
export function getAiTemplate(
  tenantId: string,
  feature: AiFeature,
  signal: AbortSignal,
): Promise<AiTemplate> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/ai/features/{feature}/template', {
        params: { path: { tenantId, feature } },
        signal,
      }),
    aiTemplateSchema,
  );
}
export function previewAiTemplate(
  tenantId: string,
  feature: AiFeature,
  promptTemplate: string,
  signal: AbortSignal,
) {
  return writeApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/ai/features/{feature}/preview', {
        params: { path: { tenantId, feature } },
        body: { promptTemplate },
        signal,
      }),
    aiTemplatePreviewSchema,
  );
}
export function getAiUsage(tenantId: string, month: string, signal: AbortSignal): Promise<AiUsage> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/ai/usage', {
        params: { path: { tenantId }, query: { month } },
        signal,
      }),
    aiUsageSchema,
  );
}

export async function sendBreakdownMessage(
  tenantId: string,
  projectId: string,
  requirementId: string,
  input: {
    sourceVersion: number;
    selectedPrds: Array<{ resourceId: string; contentRevision: number }>;
    messages: BreakdownMessage[];
  },
  idempotencyKey: string,
  stream?: {
    signal: AbortSignal;
    onProgress: (
      event: Exclude<
        z.infer<typeof breakdownStreamSchema>,
        { type: 'completed' } | { type: 'error' }
      >,
    ) => void;
  },
): Promise<BreakdownResult> {
  if (stream) {
    let result: BreakdownResult | undefined;
    await streamWriteApi(
      () =>
        apiClient.POST(
          '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/breakdown-requests/stream',
          {
            params: {
              path: { tenantId, projectId, requirementId },
              header: idempotency(idempotencyKey),
            },
            body: input,
            signal: stream.signal,
            parseAs: 'stream',
          },
        ),
      breakdownStreamSchema,
      stream.signal,
      (event) => {
        if (event.type === 'error')
          throw streamOperationError(event.status, event.code, event.requestId);
        if (event.type === 'completed') {
          result = event.result;
          return true;
        }
        stream.onProgress(event);
        return false;
      },
    );
    if (!result) throw new Error('拆解连接已中断，请检查原请求。');
    return result;
  }
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/breakdown-requests',
        {
          params: {
            path: { tenantId, projectId, requirementId },
            header: { 'Idempotency-Key': idempotencyKey, 'idempotency-key': idempotencyKey },
          },
          body: input,
        },
      ),
    breakdownResultSchema,
  );
}
export function getBreakdownRequest(
  tenantId: string,
  projectId: string,
  requirementId: string,
  key: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/breakdown-requests/by-key/{key}',
        { params: { path: { tenantId, projectId, requirementId, key } }, signal },
      ),
    breakdownRequestSchema,
  );
}
export function cancelBreakdownRequest(
  tenantId: string,
  projectId: string,
  requirementId: string,
  requestId: string,
) {
  return writeApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/breakdown-requests/{requestId}/cancel',
        { params: { path: { tenantId, projectId, requirementId, requestId } } },
      ),
    breakdownRequestSchema,
  );
}
export async function confirmBreakdown(
  tenantId: string,
  projectId: string,
  requirementId: string,
  input: {
    requestId: string;
    sourceVersion: number;
    tasks: BreakdownDraft[];
    confirmCompletedRequirement?: boolean;
  },
  idempotencyKey: string,
): Promise<{ createdTasks: { id: string }[] }> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/confirm-breakdown',
        {
          params: {
            path: { tenantId, projectId, requirementId },
            header: { 'Idempotency-Key': idempotencyKey, 'idempotency-key': idempotencyKey },
          },
          body: input,
        },
      ),
    z.object({ requestId: z.uuid(), createdTasks: z.array(z.object({ id: z.uuid() })) }),
  );
}
export async function requestRiskAdvice(
  tenantId: string,
  projectId: string,
  input: {
    riskType:
      'overdue' | 'blocked' | 'overload' | 'requirement_without_tasks' | 'project_due' | 'overtime';
    subjectId?: string;
    dataAsOf: string;
  },
  idempotencyKey: string,
  stream?: {
    signal: AbortSignal;
    onProgress: (
      event: Exclude<
        z.infer<typeof riskAdviceStreamSchema>,
        { type: 'completed' } | { type: 'error' }
      >,
    ) => void;
  },
): Promise<RiskAdvice> {
  if (stream) {
    let result: RiskAdvice | undefined;
    await streamWriteApi(
      () =>
        apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/risk-advice-requests/stream', {
          params: { path: { tenantId, projectId }, header: { 'idempotency-key': idempotencyKey } },
          body: input,
          signal: stream.signal,
          parseAs: 'stream',
        }),
      riskAdviceStreamSchema,
      stream.signal,
      (event) => {
        if (event.type === 'error')
          throw streamOperationError(event.status, event.code, event.requestId);
        if (event.type === 'completed') {
          result = event.result;
          return true;
        }
        stream.onProgress(event);
        return false;
      },
    );
    stream.signal.throwIfAborted();
    if (!result) throw new Error('Advice interrupted; check the original request.');
    return result;
  }
  const result = await apiClient.POST(
    '/api/tenants/{tenantId}/projects/{projectId}/risk-advice-requests',
    {
      params: {
        path: { tenantId, projectId },
        header: { 'Idempotency-Key': idempotencyKey, 'idempotency-key': idempotencyKey },
      },
      body: input,
    },
  );
  return expectApi(result, riskAdviceSchema);
}

export function getRiskAdviceRequest(
  tenantId: string,
  projectId: string,
  key: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/risk-advice-requests/by-key/{key}',
        { params: { path: { tenantId, projectId, key } }, signal },
      ),
    riskAdviceRequestSchema,
  );
}
export function cancelRiskAdviceRequest(tenantId: string, projectId: string, requestId: string) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/risk-advice-requests/{requestId}/cancel',
        { params: { path: { tenantId, projectId, requestId } } },
      ),
    riskAdviceRequestSchema,
  );
}
