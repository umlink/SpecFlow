import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getAiFeature, getAiSettings, getAiTemplate, getAiUsage, listAiProviders } from './api';
import type { AiFeature } from './schemas';

export const aiScope = (tenantId: string) => ['tenant', tenantId, 'ai'] as const;
export const aiKeys = {
  settings: (tenantId: string) => [...aiScope(tenantId), 'settings'] as const,
  providers: (tenantId: string) => [...aiScope(tenantId), 'providers'] as const,
  feature: (tenantId: string, feature: AiFeature) =>
    [...aiScope(tenantId), 'feature', feature] as const,
  template: (tenantId: string, feature: AiFeature) =>
    [...aiScope(tenantId), 'template', feature] as const,
  usage: (tenantId: string) => [...aiScope(tenantId), 'usage'] as const,
  availability: (tenantId: string) => ['tenant', tenantId, 'ai', 'availability'] as const,
};
export const aiSettingsQuery = (tenantId: string) =>
  queryOptions({
    queryKey: aiKeys.settings(tenantId),
    queryFn: ({ signal }) => getAiSettings(tenantId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const aiProvidersQuery = (tenantId: string) =>
  queryOptions({
    queryKey: aiKeys.providers(tenantId),
    queryFn: ({ signal }) => listAiProviders(tenantId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const aiFeatureQuery = (tenantId: string, feature: AiFeature) =>
  queryOptions({
    queryKey: aiKeys.feature(tenantId, feature),
    queryFn: ({ signal }) => getAiFeature(tenantId, feature, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const aiTemplateQuery = (tenantId: string, feature: AiFeature) =>
  queryOptions({
    queryKey: aiKeys.template(tenantId, feature),
    queryFn: ({ signal }) => getAiTemplate(tenantId, feature, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const aiUsageQuery = (tenantId: string, month: string) =>
  queryOptions({
    queryKey: aiKeys.usage(tenantId),
    queryFn: ({ signal }) => getAiUsage(tenantId, month, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export function invalidateAi(queryClient: QueryClient, tenantId: string): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: aiScope(tenantId) }),
    queryClient.invalidateQueries({ queryKey: aiKeys.availability(tenantId) }),
  ]).then(() => undefined);
}
