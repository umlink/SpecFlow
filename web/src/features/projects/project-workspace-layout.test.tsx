import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import * as api from './api';
import { ProjectWorkspaceLayout } from './project-workspace-layout';
import { project, projectA, projectB, tenantA } from './project-fixtures.test-support';

vi.mock('./api');
beforeEach(() => {
  vi.mocked(api.getProject).mockReset().mockResolvedValue(project());
  vi.mocked(api.listProjects)
    .mockReset()
    .mockResolvedValue({ items: [project()], total: 1, offset: 0, limit: 100 });
});
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[`/organizations/${tenantA}/projects/${projectA}/requirements`]}
      >
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId"
            element={<ProjectWorkspaceLayout />}
          >
            <Route path="requirements" element={<p>需求正文</p>} />
            <Route index element={<p>切换后的概览</p>} />
            <Route path="settings" element={<p>项目设置正文</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it('keeps project settings as the last tab and enters it with existing management permission', async () => {
  mount();
  await screen.findByText('需求正文');
  const nav = screen.getByRole('navigation', { name: '项目页签' });
  expect(
    within(nav)
      .getAllByRole('link')
      .map((e) => e.textContent),
  ).toEqual([
    '概览',
    '需求',
    '迭代',
    '任务',
    '测试用例',
    '缺陷',
    '风险',
    '工时',
    '周报',
    '项目设置',
  ]);
  expect(within(nav).getByRole('link', { name: '需求' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: '返回项目列表' })).toHaveAttribute(
    'href',
    `/organizations/${tenantA}/projects`,
  );
  expect(screen.queryByText('负责人 林沐')).not.toBeInTheDocument();
  expect(screen.queryByText('统一研发协作与交付节奏。')).not.toBeInTheDocument();
  expect(api.listProjects).not.toHaveBeenCalled();
  fireEvent.click(within(nav).getByRole('link', { name: '项目设置' }));
  await screen.findByText('项目设置正文');
  expect(screen.getByRole('link', { name: '项目设置' })).toHaveAttribute('aria-current', 'page');
});
it.each([false, undefined])(
  'hides project settings when management permission is %s',
  async (canManage) => {
    vi.mocked(api.getProject).mockResolvedValue(project({ canManage }));
    mount();
    await screen.findByText('需求正文');
    expect(screen.queryByRole('link', { name: '项目设置' })).not.toBeInTheDocument();
  },
);
it('searches names and keys beyond the first API page and switches to the selected project', async () => {
  const first = Array.from({ length: 100 }, (_, i) =>
    project({
      id: `00000000-0000-4000-8000-${String(i + 100).padStart(12, '0')}`,
      name: `项目 ${i}`,
      key: `P${i}`,
    }),
  );
  vi.mocked(api.listProjects).mockImplementation((_tenant, { offset }) =>
    Promise.resolve({
      items: offset ? [project({ id: projectB, name: '目标项目', key: 'TARGET' })] : first,
      total: 101,
      offset,
      limit: 100,
    }),
  );
  mount();
  await screen.findByText('需求正文');
  fireEvent.click(screen.getByLabelText('切换项目', { exact: true }));
  await screen.findByRole('option', { name: '项目 0' });
  expect(api.listProjects).toHaveBeenCalledWith(
    tenantA,
    { status: 'active', offset: 100, limit: 100 },
    expect.any(AbortSignal),
  );
  expect(screen.queryByRole('button', { name: '清空' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('切换项目搜索', { exact: true }), {
    target: { value: 'target' },
  });
  fireEvent.click(await screen.findByRole('option', { name: '目标项目' }));
  await screen.findByText('切换后的概览');
  expect(api.getProject).toHaveBeenCalledWith(tenantA, projectB, expect.any(AbortSignal));
});
