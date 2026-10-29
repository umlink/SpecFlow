import { apiClient, apiError, expectApi, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  attachmentListSchema,
  attachmentSchema,
  commentListSchema,
  commentSchema,
  iterationListSchema,
  requirementDetailSchema,
  requirementHistorySchema,
  requirementListSchema,
} from './schemas';
import type { RequirementDetail, RequirementFormValues, RequirementStatus } from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
const requirementPath = '/api/tenants/{tenantId}/projects/{projectId}/requirements' as const;
type ListQuery = NonNullable<NonNullable<operations['listRequirements']['parameters']>['query']>;
export type RequirementFilters = {
  status?: RequirementStatus;
  priority?: RequirementDetail['priority'];
  assigneeId?: string;
  iterationId?: string;
  unplanned?: boolean;
  code?: string;
};
function listQuery(filters: RequirementFilters, cursor: string | null, limit: number): ListQuery {
  return {
    limit,
    ...(cursor ? { cursor } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
    ...(filters.iterationId ? { iterationId: filters.iterationId } : {}),
    ...(filters.unplanned ? { unplanned: 'true' as const } : {}),
    ...(filters.code?.trim() ? { code: filters.code.trim() } : {}),
  };
}
export function listRequirements(
  tenantId: string,
  projectId: string,
  filters: RequirementFilters,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(requirementPath, {
        params: {
          path: { tenantId, projectId },
          query: listQuery(filters, cursor, limit),
        },
        signal,
      }),
    requirementListSchema,
  );
}
export function getRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
): Promise<RequirementDetail> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}', {
        params: { path: { tenantId, projectId, id: requirementId } },
        signal,
      }),
    requirementDetailSchema,
  );
}
function bodyFrom(values: RequirementFormValues) {
  return {
    title: values.title.trim(),
    descriptionMd: values.descriptionMd.trim() ? values.descriptionMd : null,
    priority: values.priority,
    assigneeId: values.assigneeId || null,
    iterationId: values.iterationId || null,
  };
}
export function createRequirement(
  tenantId: string,
  projectId: string,
  values: RequirementFormValues,
  idempotencyKey: string,
): Promise<RequirementDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(requirementPath, {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: bodyFrom(values),
      }),
    requirementDetailSchema,
  );
}
export async function updateRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  values: Pick<RequirementFormValues, 'title' | 'descriptionMd'>,
  version: number,
): Promise<RequirementDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
    {
      params: { path: { tenantId, projectId, id: requirementId } },
      body: {
        version,
        title: values.title,
        descriptionMd: values.descriptionMd.trim() ? values.descriptionMd : null,
      },
    },
  );
  return expectApi(result, requirementDetailSchema);
}
export async function updateRequirementFields(
  tenantId: string,
  projectId: string,
  requirementId: string,
  fields: { priority?: RequirementDetail['priority']; assigneeId?: string | null },
  version: number,
): Promise<RequirementDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
    {
      params: { path: { tenantId, projectId, id: requirementId } },
      body: {
        version,
        ...(fields.priority ? { priority: fields.priority } : {}),
        ...(fields.assigneeId !== undefined ? { assigneeId: fields.assigneeId } : {}),
      },
    },
  );
  return expectApi(result, requirementDetailSchema);
}
/** 204 responses carry no envelope, so deletion skips response parsing. */
function expectNoContent(result: { response: Response; error?: unknown }): void {
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
/** Mounting or unmounting attachments; resubmitting the full mount set activates temp uploads. */
export async function attachRequirementFiles(
  tenantId: string,
  projectId: string,
  requirementId: string,
  mountIds: string[],
  version: number,
): Promise<RequirementDetail> {
  const result = await apiClient.PATCH(
    '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
    {
      params: { path: { tenantId, projectId, id: requirementId } },
      body: { version, attachments: { mountIds } },
    },
  );
  return expectApi(result, requirementDetailSchema);
}
export async function deleteRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  version: number,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}',
    {
      params: {
        path: { tenantId, projectId, id: requirementId },
        query: { version },
        header: idempotencyHeaders(idempotencyKey),
      },
    },
  );
  expectNoContent(result);
}
export function transitionRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  to: Exclude<RequirementStatus, 'cancelled'>,
  version: number,
  options: { confirmCompletion?: boolean; idempotencyKey: string },
): Promise<RequirementDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/transition', {
        params: {
          path: { tenantId, projectId, id: requirementId },
          header: idempotencyHeaders(options.idempotencyKey),
        },
        body: {
          version,
          to,
          ...(options.confirmCompletion ? { confirmCompletion: true } : {}),
        },
      }),
    requirementDetailSchema,
  );
}
export function cancelRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  version: number,
  idempotencyKey: string,
): Promise<RequirementDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/cancel', {
        params: {
          path: { tenantId, projectId, id: requirementId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version, confirm: true },
      }),
    requirementDetailSchema,
  );
}
export function reopenRequirement(
  tenantId: string,
  projectId: string,
  requirementId: string,
  target: 'draft' | 'confirmed' | 'in_progress',
  version: number,
  idempotencyKey: string,
): Promise<RequirementDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/reopen', {
        params: {
          path: { tenantId, projectId, id: requirementId },
          header: idempotencyHeaders(idempotencyKey),
        },
        body: { version, target },
      }),
    requirementDetailSchema,
  );
}
export function moveRequirementIteration(
  tenantId: string,
  projectId: string,
  requirementId: string,
  iterationId: string | null,
  version: number,
  idempotencyKey: string,
): Promise<RequirementDetail> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/move-iteration',
        {
          params: {
            path: { tenantId, projectId, id: requirementId },
            header: idempotencyHeaders(idempotencyKey),
          },
          body: { version, iterationId },
        },
      ),
    requirementDetailSchema,
  );
}
export function listRequirementHistory(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/history', {
        params: { path: { tenantId, projectId, id: requirementId }, query: { limit: 20 } },
        signal,
      }),
    requirementHistorySchema,
  );
}
export function listRequirementComments(
  tenantId: string,
  projectId: string,
  requirementId: string,
  cursor: string | null,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/comments', {
        params: {
          path: { tenantId, projectId },
          query: {
            documentType: 'requirement',
            documentId: requirementId,
            limit: 20,
            ...(cursor ? { cursor } : {}),
          },
        },
        signal,
      }),
    commentListSchema,
  );
}
export function createRequirementComment(
  tenantId: string,
  projectId: string,
  requirementId: string,
  bodyMd: string,
  idempotencyKey: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/comments', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: {
          documentType: 'requirement',
          documentId: requirementId,
          bodyMd,
          mentions: [],
          attachments: { mountIds: [] },
        },
      }),
    commentSchema,
  );
}
export async function deleteRequirementComment(
  tenantId: string,
  projectId: string,
  commentId: string,
  version: number,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/comments/{id}',
    {
      params: {
        path: { tenantId, projectId, id: commentId },
        query: { version },
        header: idempotencyHeaders(idempotencyKey),
      },
    },
  );
  expectNoContent(result);
}
export function listRequirementAttachments(
  tenantId: string,
  projectId: string,
  requirementId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/attachments', {
        params: {
          path: { tenantId, projectId },
          query: { documentType: 'requirement', documentId: requirementId },
        },
        signal,
      }),
    attachmentListSchema,
  );
}
export async function uploadRequirementAttachment(tenantId: string, projectId: string, file: File) {
  const formData = new FormData();
  // The generated type encodes the multipart part as a string field; the browser
  // contract is a single `file` part with the raw File object.
  formData.append('file', file);
  const result = await apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/attachments', {
    params: { path: { tenantId, projectId } },
    body: formData as never,
  });
  return expectApi(result, attachmentSchema);
}
export async function fetchRequirementAttachment(
  tenantId: string,
  projectId: string,
  attachmentId: string,
  signal: AbortSignal,
): Promise<Blob> {
  const result = await apiClient.GET(
    '/api/tenants/{tenantId}/projects/{projectId}/attachments/{id}/content',
    { params: { path: { tenantId, projectId, id: attachmentId } }, signal },
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  return result.response.blob();
}
export async function deleteRequirementAttachment(
  tenantId: string,
  projectId: string,
  attachmentId: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/attachments/{id}',
    { params: { path: { tenantId, projectId, id: attachmentId } } },
  );
  expectNoContent(result);
}
export function listProjectIterations(tenantId: string, projectId: string, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/iterations', {
        params: { path: { tenantId, projectId }, query: { offset: 0, limit: 100 } },
        signal,
      }),
    iterationListSchema,
  );
}
