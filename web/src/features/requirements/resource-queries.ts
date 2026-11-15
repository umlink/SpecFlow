import { queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getResourceTree, getResourceMarkdown } from './resource-api';
import type { ResourceScope, ResourceCategory } from './resource-schemas';

export const resourceKeys = (scope: ResourceScope) =>
  [
    'tenant',
    scope.tenantId,
    'project',
    scope.projectId,
    'requirement',
    scope.requirementId,
    'resources',
  ] as const;
export const resourceTreeQuery = (scope: ResourceScope, category: ResourceCategory) =>
  queryOptions({
    queryKey: [...resourceKeys(scope), 'tree', category],
    queryFn: ({ signal }) => getResourceTree(scope, category, signal),
    retry: retryReadFailure,
    staleTime: 0,
  });
export const resourceMarkdownQuery = (scope: ResourceScope, id: string, revision: number) =>
  queryOptions({
    queryKey: [...resourceKeys(scope), 'markdown', id, revision],
    queryFn: ({ signal }) => getResourceMarkdown(scope, id, signal),
    enabled: Boolean(id),
    retry: retryReadFailure,
  });
