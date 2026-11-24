import type { operations } from '@/lib/api/schema';
import { apiClient, expectApi, idempotentWriteApi, readApi } from '@/lib/api/client';
import { defectDetailSchema, defectHistorySchema, defectListSchema } from './schemas';
import type {
  DefectCategoryFilter,
  DefectDetail,
  DefectStatus,
  DefectResolution,
  DefectScene,
} from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
export type DefectFilters = {
  sourceTestCaseId?: string;
  personScope: 'assigned_to_me' | 'reported_by_me' | 'all' | 'selected';
  personField?: 'assignee' | 'reporter';
  personIds?: string[];
  requirementIds?: string[];
  status?: DefectStatus[];
  resolution?: DefectResolution[];
  severity?: ('critical' | 'high' | 'medium' | 'low')[];
  scene?: DefectScene[];
  category?: DefectCategoryFilter;
  priority?: ('P0' | 'P1' | 'P2' | 'P3')[];
  keyword?: string;
};
type ListQuery = NonNullable<operations['listDefects']['parameters']['query']>;
export function defectFilterQuery(filters: DefectFilters): Omit<ListQuery, 'cursor' | 'limit'> {
  return {
    personScope: filters.personScope,
    ...(filters.sourceTestCaseId ? { sourceTestCaseId: filters.sourceTestCaseId } : {}),
    ...(filters.personField ? { personField: filters.personField } : {}),
    ...(filters.personIds?.length ? { personIds: filters.personIds } : {}),
    ...(filters.requirementIds?.length ? { requirementIds: filters.requirementIds } : {}),
    ...(filters.status?.length ? { status: filters.status } : {}),
    ...(filters.resolution?.length ? { resolution: filters.resolution } : {}),
    ...(filters.severity?.length ? { severity: filters.severity } : {}),
    ...(filters.scene?.length ? { scene: filters.scene } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.priority?.length ? { priority: filters.priority } : {}),
    ...(filters.keyword?.trim() ? { keyword: filters.keyword.trim() } : {}),
  };
}
export function listDefects(
  tenantId: string,
  projectId: string,
  filters: DefectFilters,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/defects', {
        params: {
          path: { tenantId, projectId },
          query: { ...defectFilterQuery(filters), limit, ...(cursor ? { cursor } : {}) },
        },
        signal,
      }),
    defectListSchema,
  );
}
export function getDefect(
  tenantId: string,
  projectId: string,
  defectId: string,
  signal: AbortSignal,
): Promise<DefectDetail> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/defects/{id}', {
        params: { path: { tenantId, projectId, id: defectId } },
        signal,
      }),
    defectDetailSchema,
  );
}
export function listDefectHistory(
  tenantId: string,
  projectId: string,
  defectId: string,
  signal: AbortSignal,
  cursor: string | null = null,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/defects/{id}/history', {
        params: {
          path: { tenantId, projectId, id: defectId },
          query: { limit: 50, ...(cursor ? { cursor } : {}) },
        },
        signal,
      }),
    defectHistorySchema,
  );
}
export function createDefect(
  tenantId: string,
  projectId: string,
  body: operations['createDefect']['requestBody']['content']['application/json'],
  key: string,
): Promise<DefectDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/defects', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(key) },
        body,
      }),
    defectDetailSchema,
  );
}
export function updateDefect(
  tenantId: string,
  projectId: string,
  defectId: string,
  body: operations['updateDefect']['requestBody']['content']['application/json'],
): Promise<DefectDetail> {
  return apiClient
    .PATCH('/api/tenants/{tenantId}/projects/{projectId}/defects/{id}', {
      params: { path: { tenantId, projectId, id: defectId } },
      body,
    })
    .then((result) => expectApi(result, defectDetailSchema));
}
export function transitionDefect(
  tenantId: string,
  projectId: string,
  defectId: string,
  body: operations['transitionDefect']['requestBody']['content']['application/json'],
  key: string,
): Promise<DefectDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/defects/{id}/transition', {
        params: { path: { tenantId, projectId, id: defectId }, header: idempotencyHeaders(key) },
        body,
      }),
    defectDetailSchema,
  );
}
