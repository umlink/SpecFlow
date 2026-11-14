import { invalidateTaskPlans } from '@/features/tasks';
import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getRequirement,
  getRequirementTaskSummary,
  listRequirementHistory,
  listRequirements,
} from './api';
import type { RequirementFilters } from './api';

export const requirementScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'requirements'] as const;
export const requirementTaskSummaryQuery = (tenantId: string, projectId: string, id: string) =>
  queryOptions({
    queryKey: ['tenant', tenantId, 'project', projectId, 'requirement-task-summary', id],
    queryFn: ({ signal }) => getRequirementTaskSummary(tenantId, projectId, id, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const requirementKeys = {
  list: (tenantId: string, projectId: string, filters: RequirementFilters) =>
    [...requirementScope(tenantId, projectId), 'list', filters] as const,
  detail: (tenantId: string, projectId: string, requirementId: string) =>
    ['tenant', tenantId, 'project', projectId, 'requirement', requirementId, 'detail'] as const,
  history: (tenantId: string, projectId: string, requirementId: string) =>
    ['tenant', tenantId, 'project', projectId, 'requirement', requirementId, 'history'] as const,
};
export const requirementListQuery = (
  tenantId: string,
  projectId: string,
  filters: RequirementFilters,
  limit = 30,
) =>
  infiniteQueryOptions({
    queryKey: requirementKeys.list(tenantId, projectId, filters),
    queryFn: ({ signal, pageParam }) =>
      listRequirements(tenantId, projectId, filters, pageParam, limit, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const requirementDetailQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
) =>
  queryOptions({
    queryKey: requirementKeys.detail(tenantId, projectId, requirementId),
    queryFn: ({ signal }) => getRequirement(tenantId, projectId, requirementId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const requirementHistoryQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
) =>
  queryOptions({
    queryKey: requirementKeys.history(tenantId, projectId, requirementId),
    queryFn: ({ signal }) => listRequirementHistory(tenantId, projectId, requirementId, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Lightweight options list for pickers (task creation, related-requirement display). */
export const requirementOptionsQuery = (tenantId: string, projectId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...requirementScope(tenantId, projectId), 'options'] as const,
    queryFn: ({ signal }) => listRequirements(tenantId, projectId, {}, null, 100, signal),
    enabled,
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Requirement writes also touch the list and any aggregate views. */
export function invalidateRequirementScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
  requirementId: string,
): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'overview'],
    }),
    invalidateTaskPlans(queryClient, tenantId, projectId),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'iterations'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'iteration'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'time'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement-task-summary'],
    }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'workbench'] }),
    queryClient.invalidateQueries({ queryKey: ['tenant', tenantId, 'my-tasks'] }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'tasks'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'dashboard'],
    }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement', requirementId],
    }),
    queryClient.invalidateQueries({ queryKey: requirementScope(tenantId, projectId) }),
    queryClient.invalidateQueries({
      queryKey: ['tenant', tenantId, 'project', projectId, 'risks'],
    }),
  ]).then(() => undefined);
}
