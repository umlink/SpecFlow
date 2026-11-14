import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getIteration,
  getIterationBurndown,
  getIterationClose,
  listIterationCloses,
  listIterations,
  previewIterationClose,
} from './api';
import type { IterationFilters } from './api';

export const iterationScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'iterations'] as const;
export const iterationKeys = {
  list: (tenantId: string, projectId: string, filters: IterationFilters) =>
    [...iterationScope(tenantId, projectId), 'list', filters] as const,
  detail: (tenantId: string, projectId: string, iterationId: string) =>
    ['tenant', tenantId, 'project', projectId, 'iteration', iterationId, 'detail'] as const,
  closes: (tenantId: string, projectId: string, iterationId: string) =>
    ['tenant', tenantId, 'project', projectId, 'iteration', iterationId, 'closes'] as const,
  close: (tenantId: string, projectId: string, iterationId: string, closeSeq: number) =>
    [
      'tenant',
      tenantId,
      'project',
      projectId,
      'iteration',
      iterationId,
      'close',
      closeSeq,
    ] as const,
  burndown: (tenantId: string, projectId: string, iterationId: string) =>
    ['tenant', tenantId, 'project', projectId, 'iteration', iterationId, 'burndown'] as const,
  closePreview: (tenantId: string, projectId: string, iterationId: string) =>
    ['tenant', tenantId, 'project', projectId, 'iteration', iterationId, 'close-preview'] as const,
};
export const iterationListQuery = (
  tenantId: string,
  projectId: string,
  filters: IterationFilters,
  limit = 20,
) =>
  infiniteQueryOptions({
    queryKey: iterationKeys.list(tenantId, projectId, filters),
    queryFn: ({ signal, pageParam }) =>
      listIterations(tenantId, projectId, filters, pageParam, limit, signal),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _, lastPageParam) => {
      const next = (typeof lastPageParam === 'number' ? lastPageParam : 0) + lastPage.items.length;
      return next < lastPage.total ? next : undefined;
    },
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const iterationDetailQuery = (tenantId: string, projectId: string, iterationId: string) =>
  queryOptions({
    queryKey: iterationKeys.detail(tenantId, projectId, iterationId),
    queryFn: ({ signal }) => getIteration(tenantId, projectId, iterationId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const iterationClosesQuery = (tenantId: string, projectId: string, iterationId: string) =>
  infiniteQueryOptions({
    queryKey: iterationKeys.closes(tenantId, projectId, iterationId),
    queryFn: ({ signal, pageParam }) =>
      listIterationCloses(tenantId, projectId, iterationId, signal, pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) =>
      page.offset + page.items.length < page.total ? page.offset + page.items.length : undefined,
    staleTime: 30000,
    retry: retryReadFailure,
  });
export const iterationCloseQuery = (
  tenantId: string,
  projectId: string,
  iterationId: string,
  closeSeq: number,
) =>
  queryOptions({
    queryKey: iterationKeys.close(tenantId, projectId, iterationId, closeSeq),
    queryFn: ({ signal }) => getIterationClose(tenantId, projectId, iterationId, closeSeq, signal),
    staleTime: Infinity,
    retry: retryReadFailure,
  });
export const iterationBurndownQuery = (tenantId: string, projectId: string, iterationId: string) =>
  queryOptions({
    queryKey: iterationKeys.burndown(tenantId, projectId, iterationId),
    queryFn: ({ signal }) => getIterationBurndown(tenantId, projectId, iterationId, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const iterationClosePreviewQuery = (
  tenantId: string,
  projectId: string,
  iterationId: string,
) =>
  queryOptions({
    queryKey: iterationKeys.closePreview(tenantId, projectId, iterationId),
    queryFn: ({ signal }) => previewIterationClose(tenantId, projectId, iterationId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
/** Lightweight options list for requirement/task pickers across features. */
export const projectIterationsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...iterationScope(tenantId, projectId), 'options'] as const,
    queryFn: ({ signal }) => listIterations(tenantId, projectId, {}, 0, 100, signal),
    staleTime: 30000,
    retry: retryReadFailure,
  });
/** Iteration writes also touch the option lists and aggregate views. */
export function invalidateIterationScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
  iterationId: string,
): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'overview'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'tasks'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId, 'task'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirements'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement-task-summary'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'time'] }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'workbench'] }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'my-tasks'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'iteration', iterationId],
    }),
    queryClient.invalidateQueries({ queryKey: iterationScope(tenantId, projectId) }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'dashboard'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'risks'],
    }),
  ]).then(() => undefined);
}
