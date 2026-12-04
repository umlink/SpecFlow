import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getMyTime,
  getMyTimeRows,
  getMyTimeSummary,
  getWorkCalendar,
  getTimePolicy,
  getTimeSummary,
  listTimeEntries,
  listMyDayEntries,
} from './api';
import type { EntriesFilter, SummaryFilter } from './api';
import { dateRangeSchema, type DateRange, type TimeEntry } from './schemas';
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
export const myDayEntriesQuery = (tenantId: string, date: string) =>
  infiniteQueryOptions({
    queryKey: [...timeScope(tenantId), 'day-entries', date],
    gcTime: 0,
    retry: retryReadFailure,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => listMyDayEntries(tenantId, date, pageParam, signal),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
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
  change?: { entries: readonly TimeEntry[]; currentUserId?: string },
): Promise<void> {
  const affectsPersonal =
    !change?.currentUserId ||
    change.entries.some((entry) => entry.user.id === change.currentUserId);
  function affectsDate(value: unknown): boolean {
    if (!change) return true;
    if (typeof value === 'string') return change.entries.some((entry) => entry.workDate === value);
    const range = dateRangeSchema.safeParse(value);
    if (!range.success) return true;
    return change.entries.some(
      (entry) => entry.workDate >= range.data.startDate && entry.workDate <= range.data.endDate,
    );
  }
  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: timeScope(tenantId),
      predicate: (query) =>
        query.queryKey[3] !== 'policy' &&
        (query.queryKey[3] === projectId ||
          (affectsPersonal &&
            ['week', 'week-summary', 'week-rows', 'day-entries'].includes(
              String(query.queryKey[3]),
            ) &&
            affectsDate(query.queryKey[4]))),
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId],
      predicate: (query) =>
        ['overview', 'dashboard', 'tasks', 'iterations'].includes(String(query.queryKey[4])) ||
        (query.queryKey[4] === 'task' && query.queryKey[6] === 'detail') ||
        (query.queryKey[4] === 'iteration' &&
          ['detail', 'burndown', 'release-preview'].includes(String(query.queryKey[6]))),
    }),
  ]);
}

export const workCalendarScope = (tenantId: string) =>
  ['tenant', tenantId, 'work-calendar'] as const;
export const workCalendarQuery = (tenantId: string, range: DateRange) =>
  queryOptions({
    queryKey: [...workCalendarScope(tenantId), range],
    queryFn: ({ signal }) => getWorkCalendar(tenantId, range, signal),
    gcTime: 0,
    retry: retryReadFailure,
  });
