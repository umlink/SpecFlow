import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as iterations from '@/features/iterations/api';
import * as workItems from '@/features/work-items/api';
import { RequirementDetailPage } from './requirement-detail-page';
import {
  commentFixture,
  iterationOption,
  memberA,
  memberOption,
  projectA,
  requirementA,
  requirementDetailFixture,
  tenantA,
} from './requirement-fixtures.test-support';
import { project as projectShape } from '@/features/projects/project-fixtures.test-support';

vi.mock('./api');
vi.mock('@/features/iterations/api');
vi.mock('@/features/work-items/api');
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    projectQuery: () => ({
      queryKey: ['project', tenantA, projectA],
      queryFn: () => Promise.resolve(projectShape()),
      staleTime: 15000,
    }),
    projectCandidatesQuery: () => ({
      queryKey: ['candidates', tenantA, projectA, ''],
      queryFn: () =>
        Promise.resolve({
          items: [memberOption(memberA, '林沐')],
          total: 1,
          offset: 0,
          limit: 100,
        }),
      enabled: true,
      staleTime: 15000,
    }),
  };
});
beforeEach(() => {
  vi.mocked(api.getRequirement).mockReset().mockResolvedValue(requirementDetailFixture());
  vi.mocked(api.listRequirementHistory).mockResolvedValue({
    items: [],
    total: 0,
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(workItems.listComments).mockResolvedValue({
    items: [commentFixture()],
    total: 1,
    pageInfo: { nextCursor: null, hasMore: false },
  });
  vi.mocked(workItems.listAttachments).mockResolvedValue({ items: [] });
  vi.mocked(iterations.listIterations).mockResolvedValue({
    items: [iterationOption()],
    total: 1,
    offset: 0,
    limit: 100,
  });
  vi.mocked(api.transitionRequirement).mockReset();
  vi.mocked(api.updateRequirement).mockReset();
  vi.mocked(workItems.createComment).mockReset();
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[
          `/organizations/${tenantA}/projects/${projectA}/requirements/${requirementA}`,
        ]}
      >
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/requirements/:requirementId"
            element={<RequirementDetailPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('requirement detail page', () => {
  it('requires confirmation before completing a requirement with unfinished tasks', async () => {
    vi.mocked(api.transitionRequirement)
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.CONFIRMATION_REQUIRED, 'Confirm'))
      .mockResolvedValueOnce(requirementDetailFixture({ status: 'done', version: 1 }));
    harness();
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '标记完成' }));
    await screen.findByText('仍有未完成的关联任务');
    fireEvent.click(screen.getByRole('button', { name: '确认完成需求' }));
    await waitFor(() => {
      expect(api.transitionRequirement).toHaveBeenCalledTimes(2);
    });
    expect(api.transitionRequirement).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      requirementA,
      'done',
      0,
      expect.objectContaining({ confirmCompletion: true }),
    );
  });
  it('saves the edited title and description with the optimistic-lock version', async () => {
    vi.mocked(api.updateRequirement).mockResolvedValue(
      requirementDetailFixture({ title: '统一登录体验（修订）', version: 1 }),
    );
    harness();
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '编辑标题与描述' }));
    fireEvent.change(screen.getByLabelText('需求标题'), {
      target: { value: '统一登录体验（修订）' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(api.updateRequirement).toHaveBeenCalledWith(
        tenantA,
        projectA,
        requirementA,
        expect.objectContaining({ title: '统一登录体验（修订）' }),
        0,
      );
    });
  });
  it('publishes a comment and shows the existing thread', async () => {
    vi.mocked(workItems.createComment).mockResolvedValue(commentFixture({ version: 1 }));
    harness();
    await screen.findByText('陈汐');
    fireEvent.change(screen.getByLabelText('评论内容'), { target: { value: '同意推进。' } });
    fireEvent.click(screen.getByRole('button', { name: '发布评论' }));
    await waitFor(() => {
      expect(workItems.createComment).toHaveBeenCalledWith(
        tenantA,
        projectA,
        'requirement',
        requirementA,
        '同意推进。',
        expect.any(String),
      );
    });
  });
  it('explains permission failures from the server', async () => {
    vi.mocked(api.getRequirement).mockRejectedValue(
      new ApiError(404, serverErrorCodes.NOT_FOUND, 'Missing'),
    );
    harness();
    await screen.findByText('需求详情加载失败');
  });
});
