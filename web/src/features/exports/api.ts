import type { operations } from '@/lib/api/schema';
import { apiClient, apiError, assertResponseScope, readRawApi } from '@/lib/api/client';

export type ExportKind = 'tasks' | 'requirements' | 'time-entries' | 'defects' | 'test-cases';
const fileNames: Record<ExportKind, string> = {
  tasks: 'tasks.xlsx',
  requirements: 'requirements.xlsx',
  'time-entries': 'time-entries.xlsx',
  defects: 'defects.xlsx',
  'test-cases': 'test-cases.xlsx',
};
async function errorBody(response: Response): Promise<unknown> {
  try {
    return await response.clone().json();
  } catch {
    return undefined;
  }
}
type ExportQuery<
  Operation extends
    | 'exportTasksExcel'
    | 'exportRequirementsExcel'
    | 'exportDefectsExcel'
    | 'exportTestCasesExcel'
    | 'exportTimeEntriesExcel',
> = Omit<NonNullable<operations[Operation]['parameters']['query']>, 'cursor' | 'limit'>;
export type ExportSelection =
  | { kind: 'tasks'; filters?: ExportQuery<'exportTasksExcel'> }
  | { kind: 'requirements'; filters?: ExportQuery<'exportRequirementsExcel'> }
  | { kind: 'defects'; filters?: ExportQuery<'exportDefectsExcel'> }
  | { kind: 'test-cases'; filters: ExportQuery<'exportTestCasesExcel'>; format?: 'xlsx' | 'xmind' }
  | { kind: 'time-entries'; filters: ExportQuery<'exportTimeEntriesExcel'> };
function request(
  tenantId: string,
  projectId: string,
  selection: ExportSelection,
  signal?: AbortSignal,
) {
  const params = { path: { tenantId, projectId } };
  if (selection.kind === 'test-cases' && selection.format === 'xmind')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/test-cases.xmind', {
      params: { ...params, query: selection.filters },
      parseAs: 'blob',
      signal,
    });
  if (selection.kind === 'test-cases')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/test-cases.xlsx', {
      params: { ...params, query: selection.filters },
      parseAs: 'blob',
      signal,
    });
  if (selection.kind === 'tasks')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/tasks.xlsx', {
      params: { ...params, query: selection.filters },
      parseAs: 'blob',
      signal,
    });
  if (selection.kind === 'requirements')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/requirements.xlsx', {
      params: { ...params, query: selection.filters },
      parseAs: 'blob',
      signal,
    });
  if (selection.kind === 'defects')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/defects.xlsx', {
      params: { ...params, query: selection.filters },
      parseAs: 'blob',
      signal,
    });
  return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/time-entries.xlsx', {
    params: { ...params, query: selection.filters },
    parseAs: 'blob',
    signal,
  });
}
/**
 * Fetches the Excel workbook with the bearer token, then hands it to the browser as a file.
 * The server reads live batches and builds a bounded workbook; interrupted downloads fail.
 */
export async function downloadExport(
  tenantId: string,
  projectId: string,
  selection: ExportSelection,
  signal?: AbortSignal,
): Promise<void> {
  const result = await readRawApi(() => request(tenantId, projectId, selection, signal));
  assertResponseScope(result.response);
  if (!result.response.ok) throw apiError(result.response.status, await errorBody(result.response));
  signal?.throwIfAborted();
  const blob = result.data;
  if (!(blob instanceof Blob)) throw apiError(result.response.status, undefined);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download =
    selection.kind === 'test-cases' && selection.format === 'xmind'
      ? 'test-cases.xmind'
      : fileNames[selection.kind];
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
