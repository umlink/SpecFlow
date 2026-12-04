import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import * as api from './api';
import { notificationKeys } from './queries';
import { NotificationPreferencesDialog } from './notification-preferences-dialog';
import type { NotificationPreferences } from './schemas';

vi.mock('./api');

it('closes after the preference receipt without refreshing notification lists or counts', async () => {
  const tenantId = '01900000-0000-7000-8000-000000000001';
  const initial: NotificationPreferences = {
    task_assigned: true,
    defect_assigned: true,
    status_changed: true,
    defect_status_changed: true,
    comment: true,
    mention: true,
    due_reminder: true,
    requirement_content_changed: true,
  };
  const saved = { ...initial, mention: false };
  vi.mocked(api.getNotificationPreferences).mockResolvedValue(initial);
  vi.mocked(api.setNotificationPreferences).mockResolvedValue(saved);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const close = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <NotificationPreferencesDialog tenantId={tenantId} open onOpenChange={close} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('checkbox', { name: '提及' }));
  fireEvent.click(screen.getByRole('button', { name: '保存偏好' }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  expect(client.getQueryData(notificationKeys.preferences(tenantId))).toEqual(saved);
  expect(invalidate).not.toHaveBeenCalled();
  expect(api.listNotifications).not.toHaveBeenCalled();
  expect(api.getUnreadCount).not.toHaveBeenCalled();
  client.clear();
});
