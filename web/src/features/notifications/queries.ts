import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { getNotificationPreferences, getUnreadCount, listNotifications } from './api';
import type { NotificationFilters } from './api';

export const notificationScope = (tenantId: string) =>
  ['tenant', tenantId, 'notifications'] as const;
export const notificationKeys = {
  list: (tenantId: string, filters: NotificationFilters) =>
    [...notificationScope(tenantId), 'list', filters] as const,
  unread: (tenantId: string) => [...notificationScope(tenantId), 'unread-count'] as const,
  preferences: (tenantId: string) => [...notificationScope(tenantId), 'preferences'] as const,
};
export const notificationsQuery = (tenantId: string, filters: NotificationFilters, limit = 20) =>
  infiniteQueryOptions({
    queryKey: notificationKeys.list(tenantId, filters),
    queryFn: ({ signal, pageParam }) =>
      listNotifications(tenantId, filters, pageParam, limit, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.pageInfo.hasMore ? (lastPage.pageInfo.nextCursor ?? undefined) : undefined,
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Drives the account avatar badge and notification menu; polling keeps the count current. */
export const unreadCountQuery = (tenantId: string) =>
  queryOptions({
    queryKey: notificationKeys.unread(tenantId),
    queryFn: ({ signal }) => getUnreadCount(tenantId, signal),
    staleTime: 30000,
    refetchInterval: 60000,
    retry: retryReadFailure,
  });
export const notificationPreferencesQuery = (tenantId: string) =>
  queryOptions({
    queryKey: notificationKeys.preferences(tenantId),
    queryFn: ({ signal }) => getNotificationPreferences(tenantId, signal),
    staleTime: 30000,
    retry: retryReadFailure,
  });
