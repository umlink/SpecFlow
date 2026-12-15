import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import { ProjectListPage } from './project-list-page';
import { project, tenantA } from './project-fixtures.test-support';

vi.mock('./api');
beforeEach(() => {
  vi.mocked(api.listProjects)
    .mockReset()
    .mockResolvedValue({
      items: [project()],
      total: 13,
      offset: 0,
      limit: 12,
    });
  vi.mocked(api.createProject).mockReset();
});
function harness(entry = `/organizations/${tenantA}/projects`) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/organizations/:tenantId/projects" element={<ProjectListPage />} />
          <Route path="/organizations/:tenantId/projects/:projectId" element={<h2>项目概览</h2>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('project list', () => {
  it('renders server totals, keeps pagination on the URL and filters archived projects', async () => {
    harness();
    await screen.findByText('协作平台');
    expect(screen.getByText(/共 13 个项目/)).toBeInTheDocument();
    expect(api.listProjects).toHaveBeenCalledWith(
      tenantA,
      { status: 'active', offset: 0, limit: 12 },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: /下一页/ }));
    await waitFor(() =>
      expect(api.listProjects).toHaveBeenCalledWith(
        tenantA,
        { status: 'active', offset: 12, limit: 12 },
        expect.any(AbortSignal),
      ),
    );
    vi.mocked(api.listProjects).mockResolvedValue({
      items: [project({ status: 'archived', name: '历史项目' })],
      total: 1,
      offset: 0,
      limit: 12,
    });
    fireEvent.click(screen.getByRole('tab', { name: '已归档' }));
    await screen.findByText('历史项目');
    expect(api.listProjects).toHaveBeenCalledWith(
      tenantA,
      { status: 'archived', offset: 0, limit: 12 },
      expect.any(AbortSignal),
    );
  });
  it('validates the create form, explains duplicate keys and enters the created project', async () => {
    harness();
    await screen.findByText('协作平台');
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }));
    await screen.findByText('请输入项目标识');
    expect(screen.getByText('请输入项目名称')).toBeInTheDocument();
    expect(api.createProject).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('项目标识'), { target: { value: 'FLOW' } });
    fireEvent.change(screen.getByLabelText('项目名称'), { target: { value: '协作平台' } });
    vi.mocked(api.createProject).mockRejectedValueOnce(
      new ApiError(409, serverErrorCodes.STATE_CONFLICT, 'Project key already exists.'),
    );
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }));
    const feedback = await screen.findByRole('alertdialog', { name: '创建项目未完成' });
    expect(feedback).toHaveTextContent('该项目标识已被使用，请更换。');
    fireEvent.click(within(feedback).getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(api.createProject).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('项目名称')).toHaveValue('协作平台');
    fireEvent.change(screen.getByLabelText('项目标识'), { target: { value: 'FLOW2' } });
    vi.mocked(api.createProject).mockResolvedValueOnce(
      project({ id: '00000000-0000-4000-8000-000000000099' }),
    );
    fireEvent.click(screen.getByRole('button', { name: '创建项目' }));
    await screen.findByRole('heading', { name: '项目概览' });
    expect(api.createProject).toHaveBeenLastCalledWith(
      tenantA,
      expect.objectContaining({ key: 'FLOW2', name: '协作平台' }),
      expect.any(String),
    );
  });
  it.each([
    {
      title: '暂时无法访问这些项目',
      message: '请重新确认访问资格。',
      error: new ApiError(403, serverErrorCodes.FORBIDDEN, 'Denied'),
    },
    {
      title: '项目内容加载失败',
      message: '请刷新页面后再查看。',
      error: new ApiError(400, serverErrorCodes.FIELD_VALIDATION, 'Invalid request'),
    },
  ])('keeps the list scope after acknowledging $title', async ({ title, message, error }) => {
    vi.mocked(api.listProjects).mockRejectedValueOnce(error);
    harness(`/organizations/${tenantA}/projects?status=archived&offset=12`);
    const feedback = await screen.findByRole('alertdialog', { name: title });
    expect(feedback).toHaveTextContent(message);
    expect(within(feedback).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(within(feedback).getByRole('button', { name: '知道了' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /重新加载|重试/ })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '已归档' })).toHaveAttribute('aria-selected', 'true');
    expect(api.listProjects).toHaveBeenCalledExactlyOnceWith(
      tenantA,
      { status: 'archived', offset: 12, limit: 12 },
      expect.any(AbortSignal),
    );
  });
});

it('recovers from an out-of-range project page instead of claiming the user has no projects', async () => {
  vi.mocked(api.listProjects).mockResolvedValue({ items: [], total: 1, offset: 24, limit: 12 });
  harness(`/organizations/${tenantA}/projects?offset=24`);
  await screen.findByText('当前页已没有项目');
  fireEvent.click(screen.getByRole('button', { name: '返回第一页' }));
  await waitFor(() =>
    expect(api.listProjects).toHaveBeenLastCalledWith(
      tenantA,
      { status: 'active', offset: 0, limit: 12 },
      expect.any(AbortSignal),
    ),
  );
});
