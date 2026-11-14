import {
  readRawApi,
  apiClient,
  apiError,
  expectApi,
  idempotentWriteApi,
  readApi,
  assertResponseScope,
} from '@/lib/api/client';
import {
  attachmentListSchema,
  attachmentSchema,
  commentListSchema,
  commentSchema,
} from './schemas';
import type { AttachmentDocumentType, DocumentType } from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
export function listComments(
  tenantId: string,
  projectId: string,
  documentType: DocumentType,
  documentId: string,
  cursor: string | null,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/comments', {
        params: {
          path: { tenantId, projectId },
          query: {
            documentType,
            documentId,
            limit: 20,
            ...(cursor ? { cursor } : {}),
          },
        },
        signal,
      }),
    commentListSchema,
  );
}
export function createComment(
  tenantId: string,
  projectId: string,
  documentType: DocumentType,
  documentId: string,
  bodyMd: string,
  idempotencyKey: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/comments', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: {
          documentType,
          documentId,
          bodyMd,
          mentions: [],
          attachments: { mountIds: [] },
        },
      }),
    commentSchema,
  );
}
/** 204 responses carry no envelope, so deletion skips response parsing. */
function expectNoContent(result: { response: Response; error?: unknown }): void {
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export async function deleteComment(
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
export function listAttachments(
  tenantId: string,
  projectId: string,
  documentType: AttachmentDocumentType,
  documentId: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/attachments', {
        params: {
          path: { tenantId, projectId },
          query: { documentType, documentId },
        },
        signal,
      }),
    attachmentListSchema,
  );
}
export async function uploadAttachment(tenantId: string, projectId: string, file: File) {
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
export async function fetchAttachmentContent(
  tenantId: string,
  projectId: string,
  attachmentId: string,
  signal: AbortSignal,
): Promise<Blob> {
  const result = await readRawApi(() =>
    apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/attachments/{id}/content', {
      params: { path: { tenantId, projectId, id: attachmentId } },
      signal,
      parseAs: 'blob',
    }),
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  assertResponseScope(result.response);
  if (!(result.data instanceof Blob)) throw apiError(result.response.status, undefined);
  return result.data;
}
export async function deleteAttachment(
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

/** Unlinking bumps the parent version and queues unreferenced files for cleanup. */
export async function unlinkAttachmentReference(
  tenantId: string,
  projectId: string,
  referenceId: string,
  version: number,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/attachment-references/{id}',
    {
      params: { path: { tenantId, projectId, id: referenceId }, query: { version } },
    },
  );
  expectNoContent(result);
}
