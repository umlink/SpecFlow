import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { apiClient, readApi, retryReadFailure, writeApi } from '@/lib/api/client';
import { projectScope } from './queries';

const endpoint = '/api/tenants/{tenantId}/projects/{projectId}/webhook';
const delivery = z.enum(['accepted', 'rejected', 'unknown', 'unavailable']);
const config = z.object({
  version: z.number().int().nonnegative(),
  available: z.boolean(),
  enabled: z.boolean(),
  provider: z.enum(['wecom', 'feishu']).nullable(),
  lastDelivery: delivery.nullable(),
  lastDeliveryAt: z.iso.datetime().nullable(),
});
export type WebhookConfig = z.infer<typeof config>;
type WebhookInput = { version: number; webhookUrl?: string };

export function projectWebhookQuery(tenantId: string, projectId: string) {
  return queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'webhook'] as const,
    queryFn: ({ signal }) =>
      readApi(
        () => apiClient.GET(endpoint, { params: { path: { tenantId, projectId } }, signal }),
        config,
      ),
    retry: retryReadFailure,
  });
}

export async function saveWebhook(
  tenantId: string,
  projectId: string,
  body: WebhookInput & { enabled: boolean },
) {
  return writeApi(
    () => apiClient.PATCH(endpoint, { params: { path: { tenantId, projectId } }, body }),
    config,
  );
}

export async function testWebhook(tenantId: string, projectId: string, body: WebhookInput) {
  return writeApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/webhook/test', {
        params: { path: { tenantId, projectId } },
        body,
      }),
    z.object({ result: delivery }),
  );
}
