import { apiClient, apiError, readApi, idempotentWriteApi, expectApi } from '@/lib/api/client';
import { labelsSchema, labelSchema } from './schemas';
import type { LabelColor } from './schemas';
const catalog = '/api/tenants/{tenantId}/projects/{projectId}/labels' as const;
const item = '/api/tenants/{tenantId}/projects/{projectId}/labels/{id}' as const;
export function listLabels(tenantId: string, projectId: string, signal: AbortSignal) {
  return readApi(
    () => apiClient.GET(catalog, { params: { path: { tenantId, projectId } }, signal }),
    labelsSchema,
  );
}
export function createLabel(
  tenantId: string,
  projectId: string,
  body: { name: string; color: LabelColor },
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(catalog, {
        params: { path: { tenantId, projectId }, header: { 'idempotency-key': key } },
        body,
      }),
    labelSchema,
  );
}
export async function updateLabel(
  tenantId: string,
  projectId: string,
  id: string,
  body: { name: string; color: LabelColor; version: number },
) {
  return expectApi(
    await apiClient.PATCH(item, { params: { path: { tenantId, projectId, id } }, body }),
    labelSchema,
  );
}
export async function deleteLabel(
  tenantId: string,
  projectId: string,
  id: string,
  version: number,
) {
  const result = await apiClient.DELETE(item, {
    params: { path: { tenantId, projectId, id }, query: { version } },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
