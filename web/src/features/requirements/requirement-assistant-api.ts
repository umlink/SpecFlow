import { apiClient, readApi, writeApi, idempotentWriteApi } from '@/lib/api/client';
import type { ResourceScope } from './resource-schemas';
import { analysisRequestSchema } from './resource-schemas';
import {
  assistantDraftResponseSchema,
  assistantConfirmResponseSchema,
} from './requirement-assistant-schemas';
import type { DraftSave, DraftConfirm } from './requirement-assistant-schemas';
export {
  createAnalysisConversation,
  listAnalysisConversations,
  getAnalysisMessages,
  streamAnalysisMessage,
  cancelAnalysisRequest,
  deleteAnalysisConversation,
  getAnalysisRequest,
} from './resource-api';
const root =
  '/api/tenants/{tenantId}/projects/{projectId}/requirements/{requirementId}/analysis-conversations/{cid}' as const;
export function getAssistantDrafts(scope: ResourceScope, cid: string, signal: AbortSignal) {
  return readApi(
    () => apiClient.GET(`${root}/draft-set`, { params: { path: { ...scope, cid } }, signal }),
    assistantDraftResponseSchema,
  );
}
export function saveAssistantDrafts(scope: ResourceScope, cid: string, body: DraftSave) {
  return writeApi(
    () => apiClient.PATCH(`${root}/draft-set`, { params: { path: { ...scope, cid } }, body }),
    assistantDraftResponseSchema,
  );
}
export function confirmAssistantDrafts(
  scope: ResourceScope,
  cid: string,
  body: DraftConfirm,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/draft-set/confirm`, {
        params: {
          path: { ...scope, cid },
          header: { 'idempotency-key': key, 'Idempotency-Key': key },
        },
        body,
      }),
    assistantConfirmResponseSchema,
  );
}
export function getAssistantRequestByKey(
  scope: ResourceScope,
  cid: string,
  key: string,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET(`${root}/requests`, {
        params: { path: { ...scope, cid }, query: { key } },
        signal,
      }),
    analysisRequestSchema,
  );
}
