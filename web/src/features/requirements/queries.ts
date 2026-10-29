import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getRequirement,
  listProjectIterations,
  listRequirementAttachments,
  listRequirementComments,
  listRequirementHistory,
  listRequirements,
} from './api';
import type { RequirementFilters } from './api';

export const requirementScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'requirements'] as const;
export const requirementKeys = {
  list: (tenantId: string, projectId: string, filters: RequirementFilters) =>
    [...requirementScope(tenantId, projectId), 'list', filters] as const,
  detail: (tenantId: string, projectId: string, requirementId: string) =>
    ['tenant', tenantId, 'project', projectId, 'requirement', requirementId, 'detail'] as const,
  history: (tenantId: string, projectId: string, requirementId: string) =>
    ['tenant', tenantId, 'project', projectId, 'requirement', requirementId, 'history'] as const,
  comments: (tenantId: string, projectId: string, requirementId: string) =>
    ['tenant', tenantId, 'project', projectId, 'requirement', requirementId, 'comments'] as const,
  attachments: (tenantId: string, projectId: string, requirementId: string) =>
    [
      'tenant',
      tenantId,
      'project',
      projectId,
      'requirement',
      requirementId,
      'attachments',
    ] as const,
  iterations: (tenantId: string, projectId: string) =>
    ['tenant', tenantId, 'project', projectId, 'iterations'] as const,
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
export const requirementCommentsQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
) =>
  infiniteQueryOptions({
    queryKey: requirementKeys.comments(tenantId, projectId, requirementId),
    queryFn: ({ signal, pageParam }) =>
      listRequirementComments(tenantId, projectId, requirementId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const requirementAttachmentsQuery = (
  tenantId: string,
  projectId: string,
  requirementId: string,
) =>
  queryOptions({
    queryKey: requirementKeys.attachments(tenantId, projectId, requirementId),
    queryFn: ({ signal }) => listRequirementAttachments(tenantId, projectId, requirementId, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const projectIterationsQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: requirementKeys.iterations(tenantId, projectId),
    queryFn: ({ signal }) => listProjectIterations(tenantId, projectId, signal),
    staleTime: 30000,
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
      queryKey: ['tenant', tenantId, 'project', projectId, 'requirement', requirementId],
    }),
    queryClient.invalidateQueries({ queryKey: requirementScope(tenantId, projectId) }),
  ]).then(() => undefined);
}
