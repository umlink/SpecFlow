import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getGeneration, getTestBasis, getTestCase, listTestCases } from './api';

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
export const testBasisQuery = (tenantId: string, projectId: string, requirementId: string) =>
  queryOptions({
    queryKey: [...testingScope(tenantId, projectId), 'basis', requirementId] as const,
    queryFn: ({ signal }) => getTestBasis(tenantId, projectId, requirementId, signal),
    staleTime: 10000,
    retry: retryReadFailure,
  });
export const testGenerationQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
  requestId: string,
) =>
  queryOptions({
    queryKey: [
      ...testingScope(tenantId, projectId),
      'generation',
      requirementId,
      requestId,
    ] as const,
    queryFn: ({ signal }) => getGeneration(tenantId, projectId, requirementId, requestId, signal),
    enabled: Boolean(requestId),
    staleTime: 1000,
    refetchInterval: (query) => (query.state.data?.status === 'processing' ? 1500 : false),
    retry: retryReadFailure,
  });
