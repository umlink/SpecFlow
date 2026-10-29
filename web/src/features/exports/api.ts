import { apiClient, apiError } from '@/lib/api/client';

export type ExportKind = 'tasks' | 'requirements' | 'time-entries';
const fileNames: Record<ExportKind, string> = {
  tasks: 'tasks.csv',
  requirements: 'requirements.csv',
  'time-entries': 'time-entries.csv',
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
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/tasks.csv', {
      params,
      parseAs: 'blob',
    });
  if (kind === 'requirements')
    return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/requirements.csv', {
      params,
      parseAs: 'blob',
    });
  if (!range) throw new Error('Time entry exports need a date range');
  return apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/exports/time-entries.csv', {
    params: { ...params, query: range },
    parseAs: 'blob',
  });
}
/**
 * Fetches the CSV with the bearer token, then hands it to the browser as a file.
 * The server streams live batches, so a mid-stream failure surfaces as a failed response.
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
