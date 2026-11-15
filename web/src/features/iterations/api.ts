import { apiClient, apiError, expectApi, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  burndownSchema,
  closeListSchema,
  closePreviewSchema,
  closeSnapshotSchema,
  iterationClosedSchema,
  iterationDetailSchema,
  iterationListSchema,
} from './schemas';
import type { IterationDetail, IterationFormValues, IterationStatus } from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
const iterationsPath = '/api/tenants/{tenantId}/projects/{projectId}/iterations' as const;
type ListQuery = NonNullable<NonNullable<operations['listIterations']['parameters']>['query']>;
export type IterationFilters = {
  q?: string;
  status?: IterationStatus;
  code?: string;
};
function listQuery(filters: IterationFilters, offset: number, limit: number): ListQuery {
  return {
    offset,
    limit,
    ...(filters.q?.trim() ? { q: filters.q.trim() } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.code?.trim() ? { code: filters.code.trim() } : {}),
  };
}
/** Iterations paginate by offset; the next page is the current offset plus the limit. */
export function listIterations(
  tenantId: string,
  projectId: string,
  filters: IterationFilters,
  offset: number,
  limit: number,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(iterationsPath, {
        params: {
          path: { tenantId, projectId },
          query: listQuery(filters, offset, limit),
        },
        signal,
      }),
    iterationListSchema,
  );
}
export function getIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  signal: AbortSignal,
): Promise<IterationDetail> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}', {
        params: { path: { tenantId, projectId, id: iterationId } },
        signal,
      }),
    iterationDetailSchema,
  );
}
function bodyFrom(values: IterationFormValues) {
  return {
    name: values.name.trim(),
    goalMd: values.goalMd.trim() ? values.goalMd : null,
    plannedStartDate: values.plannedStartDate,
    plannedEndDate: values.plannedEndDate,
  };
}
/** 只提交本次编辑的字段，避免覆盖他人刚保存的名称、目标或计划。 */
function patchFrom(values: Partial<IterationFormValues>) {
  return {
    ...(values.name === undefined ? {} : { name: values.name.trim() }),
    ...(values.goalMd === undefined ? {} : { goalMd: values.goalMd.trim() ? values.goalMd : null }),
    ...(values.plannedStartDate === undefined ? {} : { plannedStartDate: values.plannedStartDate }),
    ...(values.plannedEndDate === undefined ? {} : { plannedEndDate: values.plannedEndDate }),
  };
}
export function createIteration(
  tenantId: string,
  projectId: string,
  values: IterationFormValues,
  idempotencyKey: string,
): Promise<IterationDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(iterationsPath, {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: bodyFrom(values),
      }),
    iterationDetailSchema,
  );
}
export async function updateIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  values: IterationFormValues,
  version: number,
): Promise<IterationDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}',
    {
      params: { path: { tenantId, projectId, id: iterationId } },
      body: { version, ...bodyFrom(values) },
    },
  );
  return expectApi(result, iterationDetailSchema);
}
export async function updateIterationFields(
  tenantId: string,
  projectId: string,
  iterationId: string,
  values: Partial<IterationFormValues>,
  version: number,
): Promise<IterationDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}',
    {
      params: { path: { tenantId, projectId, id: iterationId } },
      body: { version, ...patchFrom(values) },
    },
  );
  return expectApi(result, iterationDetailSchema);
}
/** 204 responses carry no envelope, so deletion skips response parsing. */
export async function deleteIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  version: number,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}',
    {
      params: {
        path: { tenantId, projectId, id: iterationId },
        query: { version },
        header: idempotencyHeaders(idempotencyKey),
      },
    },
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export function startIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  version: number,
  idempotencyKey: string,
): Promise<IterationDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/start', {
        params: {
          path: { tenantId, projectId, id: iterationId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version },
      }),
    iterationDetailSchema,
  );
}
export function closeIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  preview: { version: number; summaryHash: string },
  idempotencyKey: string,
): Promise<IterationDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/close', {
        params: {
          path: { tenantId, projectId, id: iterationId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: {
          version: preview.version,
          summaryHash: preview.summaryHash,
          confirmCarryOver: true,
        },
      }),
    iterationClosedSchema,
  );
}
export function reopenIteration(
  tenantId: string,
  projectId: string,
  iterationId: string,
  version: number,
  idempotencyKey: string,
): Promise<IterationDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/reopen', {
        params: {
          path: { tenantId, projectId, id: iterationId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version },
      }),
    iterationDetailSchema,
  );
}
/** Pre-close summary; its version and hash must be echoed by the close command. */
export function previewIterationClose(
  tenantId: string,
  projectId: string,
  iterationId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/close-preview', {
        params: { path: { tenantId, projectId, id: iterationId }, signal },
      }),
    closePreviewSchema,
  );
}
export function listIterationCloses(
  tenantId: string,
  projectId: string,
  iterationId: string,
  signal: AbortSignal,
  offset = 0,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/closes', {
        params: { path: { tenantId, projectId, id: iterationId }, query: { offset, limit: 20 } },
        signal,
      }),
    closeListSchema,
  );
}
export function getIterationClose(
  tenantId: string,
  projectId: string,
  iterationId: string,
  closeSeq: number,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/closes/{seq}', {
        params: { path: { tenantId, projectId, id: iterationId, seq: closeSeq }, signal },
      }),
    closeSnapshotSchema,
  );
}
export function getIterationBurndown(
  tenantId: string,
  projectId: string,
  iterationId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}/burndown', {
        params: { path: { tenantId, projectId, id: iterationId }, signal },
      }),
    burndownSchema,
  );
}
/** Mounting or unmounting attachments; resubmitting the full mount set activates temp uploads. */
export async function attachIterationFiles(
  tenantId: string,
  projectId: string,
  iterationId: string,
  mountIds: string[],
  version: number,
): Promise<IterationDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/iterations/{id}',
    {
      params: { path: { tenantId, projectId, id: iterationId } },
      body: { version, attachments: { mountIds } },
    },
  );
  return expectApi(result, iterationDetailSchema);
}
