import { apiClient, apiError } from '@/lib/api/client';

export type ExportKind = 'tasks' | 'requirements' | 'time-entries';
const fileNames: Record<ExportKind, string> = {
  tasks: 'tasks.xlsx',
  requirements: 'requirements.xlsx',
  'time-entries': 'time-entries.xlsx',
};
async function errorBody(response: Response): Promise<unknown> {
  try {
    return await response.clone().json();
  } catch {
    return undefined;
  }
}
export type ExportRange = { startDate: string; endDate: string };
function request(
  tenantId: string,
  projectId: string,
  kind: ExportKind,
  range: ExportRange | undefined,
) {
  const params = { path: { tenantId, projectId } };
  if (kind === 'tasks')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/tasks.xlsx', {
      params,
      parseAs: 'blob',
    });
  if (kind === 'requirements')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/requirements.xlsx', {
      params,
      parseAs: 'blob',
    });
  if (!range) throw new Error('Time entry exports need a date range');
  return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/time-entries.xlsx', {
    params: { ...params, query: range },
    parseAs: 'blob',
  });
}
/**
 * Fetches the Excel workbook with the bearer token, then hands it to the browser as a file.
 * The server reads live batches and builds a bounded workbook; interrupted downloads fail.
 */
export async function downloadExport(
  tenantId: string,
  projectId: string,
  kind: ExportKind,
  range?: ExportRange,
): Promise<void> {
  const result = await request(tenantId, projectId, kind, range);
  if (!result.response.ok) throw apiError(result.response.status, await errorBody(result.response));
  const blob = result.data;
  if (!(blob instanceof Blob)) throw apiError(result.response.status, undefined);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileNames[kind];
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
