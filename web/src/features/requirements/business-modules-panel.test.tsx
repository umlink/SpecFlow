import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { BusinessModulesPanel } from './business-modules-panel';
import { businessModulesKey, addBusinessModules } from './business-modules-api';
import { projectA, requirementA, tenantA } from './requirement-fixtures.test-support';

vi.mock('./business-modules-api', async (original) => {
  const actual = await original<typeof import('./business-modules-api')>();
  return { ...actual, addBusinessModules: vi.fn() };
});
afterEach(() => vi.restoreAllMocks());
it('merges added modules without dropping existing ones and unlocks before background refresh', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const existing = {
    id: '00000000-0000-4000-8000-000000000011',
    requirementId: requirementA,
    name: '已有模块',
    version: 0,
  };
  const added = { ...existing, id: '00000000-0000-4000-8000-000000000012', name: '订单模块' };
  const key = businessModulesKey(tenantA, projectA, requirementA);
  client.setQueryData(key, { items: [existing], version: 0 });
  client.setQueryDefaults(key, { staleTime: Infinity });
  const refresh = vi
    .spyOn(client, 'invalidateQueries')
    .mockImplementation(() => new Promise(() => {}));
  vi.mocked(addBusinessModules).mockResolvedValue({ items: [added], version: 1 });
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <UnsavedNavigationProvider>
          <BusinessModulesPanel
            tenantId={tenantA}
            projectId={projectA}
            requirementId={requirementA}
            canWrite
          />
        </UnsavedNavigationProvider>
      ),
    },
  ]);
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '新增模块' }));
  fireEvent.change(screen.getByRole('textbox', { name: '业务模块名称' }), {
    target: { value: '订单模块' },
  });
  fireEvent.click(screen.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(client.getQueryData(key)).toEqual({ items: [existing, added], version: 1 });
  expect(screen.getByRole('button', { name: '新增模块' })).toBeEnabled();
  refresh.mockRestore();
  view.unmount();
  client.clear();
});
