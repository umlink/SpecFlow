import { apiClient, apiError, readApi, expectApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import {
  notificationListSchema,
  notificationPreferencesSchema,
  unreadCountSchema,
} from './schemas';
import type { NotificationList, NotificationPreferences, NotificationType } from './schemas';

const notificationsPath = '/api/tenants/{tenantId}/notifications' as const;
type ListQuery = NonNullable<NonNullable<operations['listNotifications']['parameters']>['query']>;
export type NotificationFilters = { type?: NotificationType; unread?: boolean };
function listQuery(
  filters: NotificationFilters,
  cursor: string | undefined,
  limit: number,
): ListQuery {
  return {
    limit,
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.unread === undefined ? {} : { unread: filters.unread ? 'true' : 'false' }),
    ...(cursor ? { cursor } : {}),
  };
}
export function listNotifications(
  tenantId: string,
  filters: NotificationFilters,
  cursor: string | undefined,
  limit: number,
  signal: AbortSignal,
): Promise<NotificationList> {
  return readApi(
    () =>
      apiClient.GET(notificationsPath, {
        params: { path: { tenantId }, query: listQuery(filters, cursor, limit) },
        signal,
      }),
    notificationListSchema,
  );
}
export function getUnreadCount(tenantId: string, signal: AbortSignal): Promise<{ count: number }> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/notifications/unread-count', {
        params: { path: { tenantId } },
        signal,
      }),
    unreadCountSchema,
  );
}
/** The server answers 204 without a body, so these writes skip response parsing. */
export async function markNotificationRead(tenantId: string, id: string): Promise<void> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/notifications/{id}/read', {
    params: { path: { tenantId, id } },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export async function markAllNotificationsRead(tenantId: string): Promise<void> {
  const result = await apiClient.POST('/api/tenants/{tenantId}/notifications/read-all', {
    params: { path: { tenantId } },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
export function getNotificationPreferences(
  tenantId: string,
  signal: AbortSignal,
): Promise<NotificationPreferences> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/notification-preferences', {
        params: { path: { tenantId } },
        signal,
      }),
    notificationPreferencesSchema,
  );
}
export async function setNotificationPreferences(
  tenantId: string,
  values: NotificationPreferences,
): Promise<NotificationPreferences> {
  const result = await apiClient.PUT('/api/tenants/{tenantId}/notification-preferences', {
    params: { path: { tenantId } },
    body: values,
  });
  return expectApi(result, notificationPreferencesSchema);
}
