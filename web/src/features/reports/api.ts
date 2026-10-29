import { apiClient, apiError, idempotentWriteApi, readApi } from '@/lib/api/client';
import {
  reportDetailSchema,
  reportGenerateResultSchema,
  reportListSchema,
  reportRequestSchema,
} from './schemas';
import type {
  ReportDetail,
  ReportGenerateResult,
  ReportList,
  ReportRange,
  ReportRequest,
} from './schemas';

const reportsPath = '/api/tenants/{tenantId}/projects/{projectId}/weekly-reports' as const;
const requestsPath = '/api/tenants/{tenantId}/projects/{projectId}/weekly-report-requests' as const;
const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
export function listWeeklyReports(
  tenantId: string,
  projectId: string,
  cursor: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<ReportList> {
  return readApi(
    () =>
      apiClient.GET(reportsPath, {
        params: {
          path: { tenantId, projectId },
          query: { limit, ...(cursor ? { cursor } : {}) },
        },
        signal,
      }),
    reportListSchema,
  );
}
export function getWeeklyReport(
  tenantId: string,
  projectId: string,
  reportId: string,
  signal: AbortSignal,
): Promise<ReportDetail> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/weekly-reports/{reportId}', {
        params: { path: { tenantId, projectId, reportId } },
        signal,
      }),
    reportDetailSchema,
  );
}
/** The request key makes retries safe: the server replays the original outcome. */
export function generateWeeklyReport(
  tenantId: string,
  projectId: string,
  range: ReportRange,
  idempotencyKey: string,
): Promise<ReportGenerateResult> {
  return idempotentWriteApi(
    () =>
      apiClient.POST(requestsPath, {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: range,
      }),
    reportGenerateResultSchema,
  );
}
/** Used to look a generation up again after a lost response or a page reload. */
export function getWeeklyReportRequest(
  tenantId: string,
  projectId: string,
  requestId: string,
  signal: AbortSignal,
): Promise<ReportRequest> {
  return readApi(
    () =>
      apiClient.GET(
        '/api/tenants/{tenantId}/projects/{projectId}/weekly-report-requests/{requestId}',
        { params: { path: { tenantId, projectId, requestId } }, signal },
      ),
    reportRequestSchema,
  );
}
/** The server answers 204 without a body, so the delete skips response parsing. */
export async function deleteWeeklyReport(
  tenantId: string,
  projectId: string,
  reportId: string,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/weekly-reports/{reportId}',
    {
      params: {
        path: { tenantId, projectId, reportId },
        header: idempotencyHeaders(idempotencyKey),
      },
    },
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
