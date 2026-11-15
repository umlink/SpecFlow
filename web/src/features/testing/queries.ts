import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getContentChangeContext, getTestCase, listTestCases } from './api';

export const testingScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'testing'] as const;
export const testCaseListQuery = (
  tenantId: string,
  projectId: string,
  query: Parameters<typeof listTestCases>[2],
) =>
  queryOptions({
    queryKey: [...testingScope(tenantId, projectId), 'cases', query] as const,
    queryFn: ({ signal }) => listTestCases(tenantId, projectId, query, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });
export const testCaseListInfiniteQuery = (
  tenantId: string,
  projectId: string,
  query: Parameters<typeof listTestCases>[2],
) =>
  infiniteQueryOptions({
    queryKey: [...testingScope(tenantId, projectId), 'cases-infinite', query] as const,
    queryFn: ({ signal, pageParam }) =>
      listTestCases(
        tenantId,
        projectId,
        { ...query, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    staleTime: 10000,
    retry: retryReadFailure,
  });
export const testCaseQuery = (tenantId: string, projectId: string, caseId: string) =>
  queryOptions({
    queryKey: [...testingScope(tenantId, projectId), 'case', caseId] as const,
    queryFn: ({ signal }) => getTestCase(tenantId, projectId, caseId, signal),
    staleTime: 5000,
    retry: retryReadFailure,
  });
export const contentChangeContextQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
) =>
  queryOptions({
    queryKey: [...testingScope(tenantId, projectId), 'content-changes', requirementId] as const,
    queryFn: ({ signal }) => getContentChangeContext(tenantId, projectId, requirementId, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });
