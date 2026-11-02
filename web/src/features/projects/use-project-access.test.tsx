import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as api from './api';
import { useProjectAccess } from './use-project-access';
import { project, tenantA, projectA } from './project-fixtures.test-support';
vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({ user: { id: 'self' }, tenants: [{ role: 'owner' }] }),
}));
beforeEach(() => {
  vi.mocked(api.getProject).mockReset();
});
it('does not turn a stale organization owner role into project management permission', async () => {
  vi.mocked(api.getProject).mockResolvedValue(project({ canManage: false }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useProjectAccess(tenantA, projectA), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  expect(result.current.canManage).toBe(false);
  await waitFor(() => expect(result.current.canWrite).toBe(true));
  expect(result.current.canManage).toBe(false);
});
it('keeps archived business writes read-only while allowing authorized access management', async () => {
  vi.mocked(api.getProject).mockResolvedValue(project({ canManage: true, status: 'archived' }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useProjectAccess(tenantA, projectA), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.canManage).toBe(true));
  expect(result.current.canWrite).toBe(false);
});
