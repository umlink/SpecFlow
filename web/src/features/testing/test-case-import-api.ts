import {
  readRawApi,
  apiClient,
  apiError,
  assertResponseScope,
  idempotentWriteApi,
} from '@/lib/api/client';
import { testCaseImportResultSchema } from './test-case-import-schemas';
import type { TestCaseImportFormat, TestCaseImportResult } from './test-case-import-schemas';

const root = '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}' as const;
const headers = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });

export function importTestCases(
  tenantId: string,
  projectId: string,
  requirementId: string,
  format: TestCaseImportFormat,
  file: File,
  key: string,
): Promise<TestCaseImportResult> {
  const body = new FormData();
  body.append('file', file);
  return idempotentWriteApi(
    () =>
      apiClient.POST(`${root}/test-case-imports`, {
        params: {
          path: { tenantId, projectId, id: requirementId },
          query: { format },
          header: headers(key),
        },
        // Generated OpenAPI types model a binary multipart part as string. The browser contract
        // requires a FormData `file` part; this matches the existing attachment upload boundary.
        body: body as never,
      }),
    testCaseImportResultSchema,
  );
}

export async function downloadTestCaseImportTemplate(
  tenantId: string,
  projectId: string,
  requirementId: string,
  format: TestCaseImportFormat,
): Promise<void> {
  const result = await readRawApi(() =>
    apiClient.GET(`${root}/test-case-import-template`, {
      params: { path: { tenantId, projectId, id: requirementId }, query: { format } },
      parseAs: 'blob',
    }),
  );
  assertResponseScope(result.response);
  if (!result.response.ok) throw apiError(result.response.status, result.error);
  if (!(result.data instanceof Blob)) throw apiError(result.response.status, undefined);
  const url = URL.createObjectURL(result.data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `test-case-import-template.${format}`;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
