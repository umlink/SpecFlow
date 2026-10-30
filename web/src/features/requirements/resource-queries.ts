import { queryOptions, infiniteQueryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import {
  getResourceTree,
  getResourceMarkdown,
  listAnalysisConversations,
  getAnalysisMessages,
} from './resource-api';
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
export const analysisKeys = (scope: ResourceScope) => [...resourceKeys(scope), 'analysis'] as const;
export const analysisConversationsQuery = (scope: ResourceScope) =>
  infiniteQueryOptions({
    queryKey: [...analysisKeys(scope), 'conversations'],
    queryFn: ({ signal, pageParam }) => listAnalysisConversations(scope, signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: retryReadFailure,
  });
export const analysisMessagesQuery = (scope: ResourceScope, cid: string) =>
  infiniteQueryOptions({
    queryKey: [...analysisKeys(scope), 'messages', cid],
    queryFn: ({ signal, pageParam }) => getAnalysisMessages(scope, cid, signal, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(cid),
    retry: retryReadFailure,
    refetchInterval: (query) =>
      query.state.data?.pages[0]?.conversation.inFlightRequestId ? 2000 : false,
  });
