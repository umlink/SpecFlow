import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import type { SessionEvent } from '@/lib/auth/session';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { AuthLifecycle } from './auth-lifecycle';

const events = vi.hoisted(() => ({
  listener: undefined as ((event: SessionEvent) => void) | undefined,
}));
vi.mock('@/lib/auth/session', () => ({
  subscribeSessionEvents: (listener: (event: SessionEvent) => void) => {
    events.listener = listener;
    return () => {
      events.listener = undefined;
    };
  },
  bootstrapSession: () => Promise.resolve(),
}));

it('clears active and inactive queries only inside the revoked project, then clears the tenant on membership loss', () => {
  const client = new QueryClient();
  const active = ['tenant', 'org', 'project', 'a', 'detail'];
  const inactive = ['tenant', 'org', 'project', 'a', 'tasks'];
  const other = ['tenant', 'org', 'project', 'b', 'detail'];
  const anotherTenant = ['tenant', 'other', 'project', 'c', 'detail'];
  for (const key of [active, inactive, other, anotherTenant]) client.setQueryData(key, 'private');
  const observer = new QueryObserver(client, {
    queryKey: active,
    queryFn: () => Promise.resolve('private'),
    enabled: false,
  });
  const unsubscribe = observer.subscribe(() => {});
  const view = render(
    <QueryClientProvider client={client}>
      <AuthLifecycle />
    </QueryClientProvider>,
  );
  act(() =>
    events.listener?.({
      type: 'access-denied',
      tenantId: 'org',
      projectId: 'a',
      error: new ApiError(404, serverErrorCodes.NOT_FOUND, 'revoked'),
    }),
  );
  expect(client.getQueryData(active)).toBeUndefined();
  expect(observer.getCurrentResult().isError).toBe(true);
  expect(client.getQueryData(inactive)).toBeUndefined();
  expect(client.getQueryData(other)).toBe('private');
  expect(client.getQueryData(anotherTenant)).toBe('private');
  act(() =>
    events.listener?.({
      type: 'access-denied',
      tenantId: 'org',
      error: new ApiError(403, serverErrorCodes.MEMBERSHIP_INACTIVE, 'revoked'),
    }),
  );
  expect(client.getQueryData(other)).toBeUndefined();
  expect(client.getQueryData(anotherTenant)).toBe('private');
  view.unmount();
  unsubscribe();
  client.clear();
});
