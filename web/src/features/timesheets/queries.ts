import { listTasks } from '@/features/tasks';
import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getMyTime,
  getMyTimeRows,
  getMyTimeSummary,
  getTimePolicy,
  getTimeSummary,
  listTimeEntries,
} from './api';
import type { EntriesFilter, SummaryFilter } from './api';
import type { DateRange } from './schemas';
export const timeScope = (tenantId: string) => ['tenant', tenantId, 'time'] as const;
export const timePolicyQuery = (tenantId: string, projectId?: string) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), 'policy', projectId ?? null],
    queryFn: ({ signal }) => getTimePolicy(tenantId, projectId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const myTimeQuery = (tenantId: string, range: DateRange, offset: number) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), 'week', range, offset],
    queryFn: ({ signal }) => getMyTime(tenantId, { ...range, offset, limit: 20 }, signal),
    gcTime: 0,
    retry: retryReadFailure,
  });
export const myTimeSummaryQuery = (tenantId: string, range: DateRange) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), 'week-summary', range],
    queryFn: ({ signal }) => getMyTimeSummary(tenantId, range, signal),
    gcTime: 0,
    retry: retryReadFailure,
  });
export const myTimeRowsQuery = (tenantId: string, range: DateRange, offset: number) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), 'week-rows', range, offset],
    queryFn: ({ signal }) => getMyTimeRows(tenantId, { ...range, offset, limit: 20 }, signal),
    gcTime: 0,
    retry: retryReadFailure,
  });
export const entriesQuery = (tenantId: string, projectId: string, filter: EntriesFilter) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), projectId, 'entries', filter],
    queryFn: ({ signal }) => listTimeEntries(tenantId, projectId, filter, signal),
    gcTime: 0,
    retry: retryReadFailure,
  });
/** Loads every page for a fixed task scope; the detail view lists all entries. */
export const taskEntriesAllQuery = (
  tenantId: string,
  projectId: string,
  filter: Omit<EntriesFilter, 'cursor' | 'limit'>,
) =>
  infiniteQueryOptions({
    queryKey: [...timeScope(tenantId), projectId, 'entries', 'all', filter],
    queryFn: ({ pageParam, signal }) =>
      listTimeEntries(tenantId, projectId, { ...filter, cursor: pageParam, limit: 100 }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.pageInfo.hasMore ? (last.pageInfo.nextCursor ?? undefined) : undefined,
    gcTime: 0,
    retry: retryReadFailure,
  });
export const timeSummaryQuery = (tenantId: string, projectId: string, filter: SummaryFilter) =>
  queryOptions({
    queryKey: [...timeScope(tenantId), projectId, 'summary', filter],
    queryFn: ({ signal }) => getTimeSummary(tenantId, projectId, filter, signal),
    retry: retryReadFailure,
  });
export async function invalidateTime(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: timeScope(tenantId) }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId] }),
  ]);
}

export const timeTaskOptionsQuery = (
  tenantId: string,
  projectId: string,
  code: string,
  enabled: boolean,
) =>
  infiniteQueryOptions({
    queryKey: ['tenant', tenantId, 'project', projectId, 'time-task-options', { code }],
    queryFn: ({ signal, pageParam }) =>
      listTasks(tenantId, projectId, code ? { code } : {}, pageParam, 30, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    enabled,
    gcTime: 0,
    maxPages: 3,
    retry: retryReadFailure,
  });
