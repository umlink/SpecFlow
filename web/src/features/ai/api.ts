import { apiClient, apiError, expectApi, readApi } from '@/lib/api/client';
import {
  aiFeatureConfigSchema,
  aiProviderSchema,
  aiProviderListSchema,
  aiSettingsSchema,
  aiTemplateSchema,
  aiUsageSchema,
  connectionTestResultSchema,
} from './schemas';
import type {
  AiFeatureConfig,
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
  values: {
    enabled: boolean;
    providerId: string | null;
    model: string | null;
    temperature: number | null;
    maxOutputTokens: number;
    promptTemplate: string | null;
  },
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
