import { apiClient, apiError, idempotentWriteApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  entriesSchema,
  entrySchema,
  myDayEntriesSchema,
  myTimeSchema,
  myTimeRowsSchema,
  myTimeSummarySchema,
  workCalendarSchema,
  timePolicySchema,
  timeSummarySchema,
} from './schemas';
import type { DateRange } from './schemas';
export type TimeTaskScope = {
  taskId?: string;
  requirementId?: string;
  iterationId?: string;
};
export type EntriesFilter = DateRange &
  TimeTaskScope & {
    userId?: string;
    nonTask?: 'true';
    limit: number;
    cursor?: string;
  };
export type SummaryFilter = DateRange &
  TimeTaskScope & {
    userId?: string;
    groupBy: 'none' | 'task' | 'user';
    offset: number;
    limit: number;
  };
export function getTimePolicy(
  tenantId: string,
  projectId: string | undefined,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time/policy', {
        params: { path: { tenantId }, query: { projectId } },
        signal,
      }),
    timePolicySchema,
  );
}
export function getMyTime(
  tenantId: string,
  query: DateRange & { offset: number; limit: number },
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time', {
        params: { path: { tenantId }, query },
        signal,
      }),
    myTimeSchema,
  );
}
export function getMyTimeSummary(tenantId: string, query: DateRange, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time/summary', {
        params: { path: { tenantId }, query },
        signal,
      }),
    myTimeSummarySchema,
  );
}
export function listMyDayEntries(
  tenantId: string,
  date: string,
  cursor: string | undefined,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time/entries', {
        params: { path: { tenantId }, query: { date, cursor } },
        signal,
      }),
    myDayEntriesSchema,
  );
}
export function getMyTimeRows(
  tenantId: string,
  query: DateRange & { offset: number; limit: number },
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time/rows', {
        params: { path: { tenantId }, query },
        signal,
      }),
    myTimeRowsSchema,
  );
}
export function listTimeEntries(
  tenantId: string,
  projectId: string,
  query: EntriesFilter,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/time-entries', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    entriesSchema,
  );
}
export function getTimeSummary(
  tenantId: string,
  projectId: string,
  query: SummaryFilter,
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/time-summary', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    timeSummarySchema,
  );
}
type CreateBody = operations['createTimeEntry']['requestBody']['content']['application/json'];
type PatchBody = operations['updateTimeEntry']['requestBody']['content']['application/json'];
const headers = (key: string) => ({ 'Idempotency-Key': key, 'idempotency-key': key });
export function createTimeEntry(
  tenantId: string,
  projectId: string,
  body: CreateBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/time-entries', {
        params: { path: { tenantId, projectId }, header: headers(key) },
        body,
      }),
    entrySchema,
  );
}
export function updateTimeEntry(
  tenantId: string,
  projectId: string,
  entryId: string,
  body: PatchBody,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}/time-entries/{entryId}', {
        params: { path: { tenantId, projectId, entryId }, header: headers(key) },
        body,
      }),
    entrySchema,
  );
}
export async function deleteTimeEntry(
  tenantId: string,
  projectId: string,
  entryId: string,
  version: number,
  key: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/time-entries/{entryId}',
    {
      params: { path: { tenantId, projectId, entryId }, query: { version }, header: headers(key) },
    },
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}

export function getWorkCalendar(tenantId: string, range: DateRange, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-time/calendar', {
        params: { path: { tenantId }, query: range },
        signal,
      }),
    workCalendarSchema,
  );
}
