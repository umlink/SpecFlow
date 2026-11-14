import {
  readRawApi,
  apiClient,
  apiError,
  idempotentWriteApi,
  readApi,
  writeApi,
  writeNoContentApi,
  assertResponseScope,
  streamWriteApi,
  streamOperationError,
} from '@/lib/api/client';
import { attachmentSchema } from '@/features/work-items/schemas';
import {
  resourceTreeSchema,
  resourceMutationSchema,
  resourceMarkdownSchema,
  resourceTicketSchema,
  analysisConversationSchema,
  analysisConversationListSchema,
  analysisMessagesSchema,
  analysisRequestSchema,
  analysisStreamEventSchema,
} from './resource-schemas';
import type {
  ResourceScope,
  ResourceCategory,
  ResourceCreate,
  ResourcePatch,
  ResourceReplace,
  AnalysisInput,
} from './resource-schemas';

const root = '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}' as const;
const headers = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });
export function getResourceTree(
  scope: ResourceScope,
  category: ResourceCategory,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/resources`, { params: { path: scope, query: { category } }, signal }),
    resourceTreeSchema,
  );
}
export function createResource(scope: ResourceScope, body: ResourceCreate, key: string) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/resources`, { params: { path: scope, header: headers(key) }, body }),
    resourceMutationSchema,
  );
}
export function patchResource(scope: ResourceScope, id: string, body: ResourcePatch) {
  return writeApi(
    () => apiClient.PATCH(`${root}/resources/{id}`, { params: { path: { ...scope, id } }, body }),
    resourceMutationSchema,
  );
}
export function replaceResource(
  scope: ResourceScope,
  id: string,
  body: ResourceReplace,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/resources/{id}/replace`, {
        params: { path: { ...scope, id }, header: headers(key) },
        body,
      }),
    resourceMutationSchema,
  );
}
export async function deleteResource(
  scope: ResourceScope,
  id: string,
  version: number,
  treeVersion: number,
) {
  return writeNoContentApi(() =>
    apiClient.DELETE(`${root}/resources/{id}`, {
      params: { path: { ...scope, id }, query: { version, treeVersion } },
    }),
  );
}
export async function uploadResource(scope: ResourceScope, category: ResourceCategory, file: File) {
  const body = new FormData();
  body.append('file', file); // Generated multipart uses a string field; the browser sends a binary File.
  return writeApi(
    () =>
      apiClient.POST(`${root}/resource-uploads`, {
        params: { path: scope, query: { category } },
        body: body as never,
      }),
    attachmentSchema,
  );
}
export function getResourceMarkdown(scope: ResourceScope, id: string, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET(`${root}/resources/{id}/markdown`, {
        params: { path: { ...scope, id } },
        signal,
      }),
    resourceMarkdownSchema,
  );
}
export async function downloadResource(scope: ResourceScope, node: { id: string; name: string }) {
  const result = await readRawApi(() =>
    apiClient.GET(`${root}/resources/{id}/download`, {
      params: { path: { ...scope, id: node.id } },
      parseAs: 'blob',
    }),
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  assertResponseScope(result.response);
  if (!(result.data instanceof Blob)) throw new Error('文件内容无效');
  const url = URL.createObjectURL(result.data);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = node.name;
    anchor.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
export function createPreviewTicket(scope: ResourceScope, id: string, contentRevision: number) {
  return writeApi(
    () =>
      apiClient.POST(`${root}/resources/{id}/preview-tickets`, {
        params: { path: { ...scope, id } },
        body: { contentRevision },
      }),
    resourceTicketSchema,
  );
}
export function listAnalysisConversations(
  scope: ResourceScope,
  signal: AbortSignal,
  cursor?: string,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/analysis-conversations`, {
        params: { path: scope, query: { limit: 20, ...(cursor ? { cursor } : {}) } },
        signal,
      }),
    analysisConversationListSchema,
  );
}
export function createAnalysisConversation(scope: ResourceScope, key: string) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/analysis-conversations`, {
        params: { path: scope, header: headers(key) },
        body: {},
      }),
    analysisConversationSchema,
  );
}
export function getAnalysisMessages(
  scope: ResourceScope,
  cid: string,
  signal: AbortSignal,
  cursor?: string,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/analysis-conversations/{cid}/messages`, {
        params: { path: { ...scope, cid }, query: { limit: 50, ...(cursor ? { cursor } : {}) } },
        signal,
      }),
    analysisMessagesSchema,
  );
}
export function sendAnalysisMessage(
  scope: ResourceScope,
  cid: string,
  body: AnalysisInput,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/analysis-conversations/{cid}/messages`, {
        params: { path: { ...scope, cid }, header: headers(key) },
        body,
      }),
    analysisRequestSchema,
  );
}
export async function streamAnalysisMessage(
  scope: ResourceScope,
  cid: string,
  body: AnalysisInput,
  key: string,
  signal: AbortSignal,
  onProgress: (
    event:
      | { type: 'started'; requestId: string }
      | { type: 'preview'; text: string }
      | { type: 'reset' },
  ) => void,
) {
  let result: import('zod').z.infer<typeof analysisRequestSchema> | undefined;
  await streamWriteApi(
    () =>
      apiClient.POST(`${root}/analysis-conversations/{cid}/messages/stream`, {
        params: { path: { ...scope, cid }, header: headers(key) },
        body,
        signal,
        parseAs: 'stream',
      }),
    analysisStreamEventSchema,
    signal,
    (event) => {
      if (event.type === 'error')
        throw streamOperationError(event.status, event.code, event.requestId);
      if (event.type === 'completed') {
        result = event.result;
        return true;
      }
      onProgress(event);
      return false;
    },
  );
  if (!result) throw new Error('回答未完成，请回查会话。');
  return result;
}
export function getAnalysisRequest(
  scope: ResourceScope,
  cid: string,
  rid: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/analysis-conversations/{cid}/requests/{rid}`, {
        params: { path: { ...scope, cid, rid } },
        signal,
      }),
    analysisRequestSchema,
  );
}
export function cancelAnalysisRequest(scope: ResourceScope, cid: string, rid: string) {
  return writeApi(
    () =>
      apiClient.POST(`${root}/analysis-conversations/{cid}/requests/{rid}/cancel`, {
        params: { path: { ...scope, cid, rid } },
      }),
    analysisRequestSchema,
  );
}
export async function deleteAnalysisConversation(
  scope: ResourceScope,
  cid: string,
  version: number,
) {
  return writeNoContentApi(() =>
    apiClient.DELETE(`${root}/analysis-conversations/{cid}`, {
      params: { path: { ...scope, cid }, query: { version } },
    }),
  );
}
