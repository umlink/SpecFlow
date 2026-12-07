import type { RichDocument } from '@/lib/rich-text';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { requirementKeys } from './queries';
import { requirementCommandResultSchema } from './schemas';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { UnsavedNavigationProvider } from '@/hooks/use-unsaved-navigation';
import { serverErrorCodes } from '@/lib/api/error-codes';
import * as api from './api';
import * as iterations from '@/features/iterations/api';
import * as projectsApi from '@/features/projects/api';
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
vi.mock('./business-modules-api', () => ({
  businessModulesQuery: (tenantId: string, projectId: string, id: string) => ({
    queryKey: ['tenant', tenantId, 'project', projectId, 'business-modules', id],
    queryFn: () => Promise.resolve({ items: [], version: 0 }),
  }),
  addBusinessModules: vi.fn(),
  updateBusinessModule: vi.fn(),
  deleteBusinessModule: vi.fn(),
  generateBusinessModules: vi.fn(),
}));
vi.mock('@/features/iterations/api');
vi.mock('@/features/projects/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects/api')>();
  return { ...actual, listProjectMemberCandidates: vi.fn() };
});
vi.mock('@/features/work-items/api');
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
    disabled,
  }: {
    value: string;
    onChange: (value: string, document: RichDocument) => void;
    ariaLabel: string;
    disabled?: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(event) =>
        onChange(event.target.value, {
          version: 1,
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: event.target.value }] }],
          },
        })
      }
    />
  ),
}));
vi.mock('@/features/projects', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/projects')>();
  return {
    ...actual,
    useProjectAccess: () => ({
      canManage: true,
      canWrite: true,
      userId: '00000000-0000-4000-8000-000000000003',
    }),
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
  sessionStorage.clear();
  vi.mocked(api.getRequirementTaskSummary).mockResolvedValue({
    counts: { todo: 0, in_progress: 0, blocked: 0, done: 0, cancelled: 0 },
    dataAsOf: '2026-10-31T00:00:00Z',
  });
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
  vi.mocked(iterations.listIterationNames).mockResolvedValue({ items: [iterationOption()] });
  vi.mocked(iterations.listIterations).mockResolvedValue({
    items: [iterationOption()],
    total: 1,
    offset: 0,
    limit: 100,
  });
  vi.mocked(projectsApi.listProjectMemberCandidates).mockResolvedValue({
    items: [memberOption(memberA, '林沐')],
    total: 1,
    offset: 0,
    limit: 10,
  });
  vi.mocked(api.transitionRequirement).mockReset();
  vi.mocked(api.updateRequirementFields).mockReset();
  vi.mocked(workItems.createComment).mockReset();
});
it('commits the returned version and unlocks while background refresh is still pending', async () => {
  vi.mocked(api.getRequirement).mockResolvedValue(requirementDetailFixture({ status: 'draft' }));
  const updated = requirementDetailFixture({ status: 'confirmed', version: 1 });
  vi.mocked(api.transitionRequirement).mockResolvedValue(
    requirementCommandResultSchema.parse(updated),
  );
  const { client } = harness();
  await screen.findByText('统一登录体验');
  const refresh = vi
    .spyOn(client, 'invalidateQueries')
    .mockImplementation(() => new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: '状态（推进或回退）' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '已确认' }));
  await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.getByRole('button', { name: '状态（推进或回退）' })).toBeEnabled(),
  );
  expect(
    client.getQueryData(requirementKeys.detail(tenantA, projectA, requirementA)),
  ).toMatchObject({
    version: 1,
    status: 'confirmed',
    title: '统一登录体验',
  });
  fireEvent.click(screen.getByRole('button', { name: '状态（推进或回退）' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '草案' }));
  await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(2));
  expect(api.transitionRequirement).toHaveBeenLastCalledWith(
    tenantA,
    projectA,
    requirementA,
    'draft',
    1,
    expect.any(Object),
  );
  refresh.mockRestore();
});
it('shows a rejected status change in an error dialog instead of an inline alert', async () => {
  vi.mocked(api.getRequirement).mockResolvedValue(
    requirementDetailFixture({ status: 'confirmed', iterationId: null }),
  );
  vi.mocked(api.transitionRequirement).mockRejectedValue(
    new ApiError(409, serverErrorCodes.REQUIREMENT_NOT_PLANNED, 'Requirement not planned'),
  );
  harness();
  await screen.findByText('统一登录体验');
  fireEvent.click(screen.getByRole('button', { name: '状态（推进或回退）' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '实现中' }));
  await screen.findByText(/进入实现中前，请先把需求排入迭代。/);
  expect(screen.getByRole('alertdialog', { name: '操作未完成' })).toHaveTextContent(
    '进入实现中前，请先把需求排入迭代。',
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(api.transitionRequirement).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: '状态（推进或回退）' })).toHaveTextContent('已确认');
  expect(api.transitionRequirement).toHaveBeenCalledTimes(1);
});
function harness(search = '') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const router = createMemoryRouter(
    [
      {
        path: '/organizations/:tenantId/projects/:projectId/requirements/:requirementId',
        element: (
          <UnsavedNavigationProvider>
            <RequirementDetailPage />
          </UnsavedNavigationProvider>
        ),
      },
      {
        path: '/organizations/:tenantId/projects/:projectId/requirements',
        element: <h1>需求列表</h1>,
      },
      { path: '/away', element: <p>已离开需求</p> },
    ],
    {
      initialEntries: [
        `/organizations/${tenantA}/projects/${projectA}/requirements/${requirementA}${search}`,
      ],
    },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...view, client, router };
}
it('protects a comment-only draft on departure but permits hidden tabs and task parameters', async () => {
  const { router } = harness();
  const input = await screen.findByRole('textbox', { name: '评论内容' });
  fireEvent.change(input, { target: { value: '未发布评论' } });
  fireEvent.click(screen.getByRole('button', { name: '状态时间线' }));
  await waitFor(() => expect(router.state.location.search).toBe('?tab=timeline'));
  expect(input.isConnected).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '概览' }));
  const pathname = router.state.location.pathname;
  await act(async () => {
    await router.navigate(`${pathname}?taskId=task&taskProjectId=${projectA}`);
  });
  expect(input).toHaveValue('未发布评论');
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  await act(async () => {
    void router.navigate('/away');
    await Promise.resolve();
  });
  expect(await screen.findByText('放弃未保存的修改？')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(pathname);
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(input).toHaveValue('未发布评论');
  await act(async () => {
    void router.navigate('/away');
    await Promise.resolve();
  });
  fireEvent.click(await screen.findByRole('button', { name: '放弃并离开' }));
  expect(await screen.findByText('已离开需求')).toBeInTheDocument();
});

it('blocks abandoning a pending comment, retains a failed draft, and unlocks after success', async () => {
  let rejectPublish: (error: Error) => void = () => {
    throw new Error('Publish request has not started');
  };
  const pending = new Promise<Awaited<ReturnType<typeof workItems.createComment>>>(
    (_resolve, reject) => {
      rejectPublish = reject;
    },
  );
  vi.mocked(workItems.createComment).mockReturnValueOnce(pending);
  const { router } = harness();
  const input = await screen.findByRole('textbox', { name: '评论内容' });
  fireEvent.change(input, { target: { value: '等待发布结果' } });
  fireEvent.click(screen.getByRole('button', { name: '发布评论' }));
  await waitFor(() => expect(workItems.createComment).toHaveBeenCalledTimes(1));
  await act(async () => {
    void router.navigate('/away');
    await Promise.resolve();
  });
  expect(await screen.findByText('正在保存，请稍候')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '放弃并离开' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  await act(async () => {
    rejectPublish(new Error('offline'));
    await pending.catch(() => undefined);
  });
  expect(await screen.findByText('评论未发布，请重试。')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(input).toHaveValue('等待发布结果');
  vi.mocked(workItems.createComment).mockResolvedValue(commentFixture());
  fireEvent.click(screen.getByRole('button', { name: '发布评论' }));
  await waitFor(() => expect(input).toHaveValue(''));
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
  await act(async () => {
    await router.navigate('/away');
  });
  expect(await screen.findByText('已离开需求')).toBeInTheDocument();
});

describe('requirement detail page', () => {
  it('keeps only test cases beside the tabs and moves history into the final tab', async () => {
    const { router } = harness();
    await screen.findByText('统一登录体验');
    const nav = screen.getByRole('navigation', { name: '需求内容' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['概览', 'PRD 文档', '交互稿', '关联任务', '附件', '状态时间线']);
    expect(screen.getByText('需求概述')).toBeVisible();
    expect(screen.queryByText('Markdown 格式；脚本与原始 HTML 会被转义。')).not.toBeInTheDocument();
    expect(screen.queryByText('暂无状态变化记录。')).not.toBeVisible();
    const row = nav.parentElement;
    expect(row).toContainElement(screen.getByRole('button', { name: '测试用例' }));
    expect(screen.queryByRole('button', { name: '复制任务拆解指令' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '复制交付审查指令' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '当前需求测试用例' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: '状态时间线' }));
    await screen.findByText('暂无状态变化记录。');
    expect(router.state.location.search).toBe('?tab=timeline');
    expect(screen.getByText('暂无状态变化记录。')).toBeVisible();
    expect(screen.getByText('需求概述')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: '复制任务拆解指令' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: '概览' }));
    expect(screen.getByText('需求概述')).toBeVisible();
    expect(screen.getByText('暂无状态变化记录。')).not.toBeVisible();
  });
  it('restores the timeline tab from the URL and preserves its failure retry', async () => {
    vi.mocked(api.listRequirementHistory).mockRejectedValue(new Error('unavailable'));
    harness('?tab=timeline');
    await screen.findByRole('alertdialog', { name: '需求时间线加载失败' });
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    const retry = await screen.findByRole('button', { name: '重新加载需求时间线' });
    expect(screen.getByRole('button', { name: '状态时间线' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByText('需求概述')).not.toBeVisible();
    vi.mocked(api.listRequirementHistory).mockResolvedValue({
      items: [],
      total: 0,
      pageInfo: { nextCursor: null, hasMore: false },
    });
    fireEvent.click(retry);
    expect(await screen.findByText('暂无状态变化记录。')).toBeVisible();
  });
  it('does not render the label picker on the requirement detail page', async () => {
    harness();
    await screen.findByText('统一登录体验');
  });
  it('reassigns through the existing versioned endpoint and shows the confirmed value', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateRequirementFields).mockImplementation(() => {
      const updated = requirementDetailFixture({ assignee: null, version: 1 });
      vi.mocked(api.getRequirement).mockResolvedValue(updated);
      return Promise.resolve(updated);
    });
    harness();
    await screen.findByText('统一登录体验');
    await user.click(screen.getByRole('combobox', { name: '负责人' }));
    await user.click(await screen.findByRole('option', { name: '未分配' }));
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: '负责人' })).toHaveTextContent('未分配'),
    );
    expect(api.updateRequirementFields).toHaveBeenCalledWith(
      tenantA,
      projectA,
      requirementA,
      { assigneeId: null },
      0,
    );
  });
  it('surfaces an assignee conflict without claiming the change is saved', async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateRequirementFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, '内容已更新'),
    );
    harness();
    await screen.findByText('统一登录体验');
    await user.click(screen.getByRole('combobox', { name: '负责人' }));
    await user.click(await screen.findByRole('option', { name: '未分配' }));
    await screen.findByText(/需求已被他人更新/);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByRole('combobox', { name: '负责人' })).toHaveTextContent('林沐');
    expect(screen.getByRole('button', { name: '加载最新需求' })).toBeEnabled();
  });
  it('requires confirmation before completing a requirement with unfinished tasks', async () => {
    vi.mocked(api.transitionRequirement)
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.CONFIRMATION_REQUIRED, 'Confirm'))
      .mockResolvedValueOnce(requirementDetailFixture({ status: 'done', version: 1 }));
    harness();
    await screen.findByText('统一登录体验');
    expect(screen.queryByRole('button', { name: '编辑需求' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '推进需求' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '排入迭代' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '状态（推进或回退）' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '标记完成' }));
    await screen.findByText('暂无有效关联任务');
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
  it('edits the title alone and submits only the title with its original version', async () => {
    vi.mocked(api.updateRequirementFields).mockResolvedValue(
      requirementDetailFixture({ version: 1 }),
    );
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑需求名称' }));
    const input = screen.getByRole('textbox', { name: '需求标题' });
    expect(input).toHaveFocus();
    expect(screen.queryByLabelText('需求描述')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('需求验收标准')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '取消编辑' })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: '只修改标题' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(api.updateRequirementFields).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(api.updateRequirementFields).toHaveBeenCalledWith(
        tenantA,
        projectA,
        requirementA,
        { title: '只修改标题' },
        0,
      ),
    );
  });
  it('saves a changed title on blur and skips unchanged titles', async () => {
    vi.mocked(api.updateRequirementFields).mockResolvedValue(
      requirementDetailFixture({ version: 1 }),
    );
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑需求名称' }));
    fireEvent.blur(screen.getByLabelText('需求标题'));
    expect(api.updateRequirementFields).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '编辑需求名称' }));
    const input = screen.getByLabelText('需求标题');
    fireEvent.change(input, { target: { value: '失焦保存的新标题' } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(api.updateRequirementFields).toHaveBeenCalledWith(
        tenantA,
        projectA,
        requirementA,
        { title: '失焦保存的新标题' },
        0,
      ),
    );
  });
  it('preserves the title draft after an automatic save fails', async () => {
    vi.mocked(api.updateRequirementFields).mockRejectedValue(new Error('offline'));
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑需求名称' }));
    const input = screen.getByLabelText('需求标题');
    fireEvent.change(input, { target: { value: '需要保留的标题' } });
    fireEvent.blur(input);
    await screen.findByText(/保存结果待核对/);
    expect(input).toHaveValue('需要保留的标题');
    expect(screen.queryByRole('button', { name: '保存' })).not.toBeInTheDocument();
  });
  it.each([
    ['descriptionMd', '编辑需求概述', '需求描述', '需求验收标准'],
    ['acceptanceCriteriaMd', '编辑验收标准', '需求验收标准', '需求描述'],
  ] as const)(
    'edits %s without submitting other fields or their rich documents',
    async (field, button, label, otherLabel) => {
      vi.mocked(api.updateRequirementFields).mockResolvedValue(
        requirementDetailFixture({ version: 1 }),
      );
      harness();
      fireEvent.click(await screen.findByRole('button', { name: button }));
      expect(screen.queryByLabelText('需求标题')).not.toBeInTheDocument();
      expect(screen.queryByLabelText(otherLabel)).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(label), { target: { value: '独立编辑正文' } });
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      await waitFor(() =>
        expect(api.updateRequirementFields).toHaveBeenCalledWith(
          tenantA,
          projectA,
          requirementA,
          {
            [field]: '独立编辑正文',
            documents: {
              [field]: {
                version: 1,
                content: {
                  type: 'doc',
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: '独立编辑正文' }] },
                  ],
                },
              },
            },
          },
          0,
        ),
      );
    },
  );
  it('keeps a standalone draft after a version conflict and preserves the initial version', async () => {
    vi.mocked(api.updateRequirementFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'),
    );
    const { client } = harness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑验收标准' }));
    fireEvent.change(screen.getByLabelText('需求验收标准'), { target: { value: '我的验收修改' } });
    act(() => {
      client.setQueryData(
        requirementKeys.detail(tenantA, projectA, requirementA),
        requirementDetailFixture({ title: '他人修改的标题', version: 2 }),
      );
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/需求已被他人更新/);
    expect(screen.getByLabelText('需求验收标准')).toHaveValue('我的验收修改');
    expect(vi.mocked(api.updateRequirementFields).mock.calls[0]?.[3]).not.toHaveProperty('title');
    expect(vi.mocked(api.updateRequirementFields).mock.calls[0]?.[4]).toBe(0);
  });
  it('cancels title editing with Escape without saving and hides comment guidance', async () => {
    harness();
    fireEvent.click(await screen.findByRole('button', { name: '编辑需求名称' }));
    const input = screen.getByLabelText('需求标题');
    fireEvent.change(input, { target: { value: '未保存标题' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByLabelText('需求标题')).not.toBeInTheDocument();
    expect(api.updateRequirementFields).not.toHaveBeenCalled();
    expect(screen.queryByText('支持 Markdown；按时间从新到旧排列。')).not.toBeInTheDocument();
  });
  it('does not expose standalone editing in an archived project', async () => {
    const { client } = harness();
    await screen.findByRole('button', { name: '编辑需求名称' });
    act(() => {
      client.setQueryData(['project', tenantA, projectA], projectShape({ status: 'archived' }));
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: '编辑需求名称' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: '编辑需求概述' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑验收标准' })).not.toBeInTheDocument();
  });
  it('keeps edited criteria and the original version when background data changes and save conflicts', async () => {
    vi.mocked(api.updateRequirementFields).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'),
    );
    const { client } = harness();
    await screen.findByText('统一登录体验');
    fireEvent.click(screen.getByRole('button', { name: '编辑验收标准' }));
    fireEvent.change(screen.getByLabelText('需求验收标准'), {
      target: { value: '- 我的未保存验收标准' },
    });
    await act(async () => {
      client.setQueryData(
        requirementKeys.detail(tenantA, projectA, requirementA),
        requirementDetailFixture({
          acceptanceCriteriaMd: 'Someone else changed criteria',
          version: 3,
        }),
      );
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/需求已被他人更新，请核对最新内容后重试。/);
    expect(api.updateRequirementFields).toHaveBeenCalledWith(
      tenantA,
      projectA,
      requirementA,
      expect.objectContaining({ acceptanceCriteriaMd: '- 我的未保存验收标准' }),
      0,
    );
    expect(screen.getByLabelText('需求验收标准')).toHaveValue('- 我的未保存验收标准');
  });
  it('resets the editing state when switching to another requirement', async () => {
    const nextId = '00000000-0000-4000-8000-000000000099';
    vi.mocked(api.getRequirement).mockImplementation((_tenant, _project, id) =>
      Promise.resolve(
        id === nextId
          ? requirementDetailFixture({
              id: nextId,
              title: 'Second requirement',
              acceptanceCriteriaMd: 'SECOND_CRITERIA',
            })
          : requirementDetailFixture({ acceptanceCriteriaMd: 'FIRST_CRITERIA' }),
      ),
    );
    const { router } = harness();
    await screen.findByText('FIRST_CRITERIA');
    fireEvent.click(screen.getByRole('button', { name: '编辑验收标准' }));
    await act(async () => {
      await router.navigate(
        `/organizations/${tenantA}/projects/${projectA}/requirements/${nextId}`,
      );
    });
    await screen.findByRole('heading', { name: 'Second requirement' });
    expect(screen.getByText('SECOND_CRITERIA')).toBeInTheDocument();
    expect(screen.queryByLabelText('需求验收标准')).not.toBeInTheDocument();
    expect(screen.queryByText('FIRST_CRITERIA')).not.toBeInTheDocument();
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

it('prevents repeated completion requests while the first command is pending', async () => {
  vi.mocked(api.transitionRequirement).mockImplementation(() => new Promise(() => {}));
  harness();
  await screen.findByText('统一登录体验');
  const trigger = screen.getByRole('button', { name: '状态（推进或回退）' });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('menuitem', { name: '标记完成' }));
  await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(1));
  expect(trigger).toBeDisabled();
});
it('loads the latest requirement for comparison without replacing its conflicting draft', async () => {
  vi.mocked(api.updateRequirementFields).mockRejectedValueOnce(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'),
  );
  harness();
  await screen.findByText('统一登录体验');
  fireEvent.click(screen.getByRole('button', { name: '编辑需求名称' }));
  fireEvent.change(screen.getByLabelText('需求标题'), { target: { value: '我的修改' } });
  fireEvent.keyDown(screen.getByLabelText('需求标题'), { key: 'Enter' });
  await screen.findByRole('alertdialog', { name: '操作未完成' });
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  const review = await screen.findByRole('button', { name: '查看最新内容' });
  vi.mocked(api.getRequirement).mockResolvedValue(
    requirementDetailFixture({ title: '服务器新标题', version: 2 }),
  );
  fireEvent.click(review);
  await screen.findByDisplayValue(/服务器新标题/);
  expect(screen.getByLabelText<HTMLTextAreaElement>('本次输入').value).toContain('我的修改');
  expect(api.updateRequirementFields).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
  expect(screen.getByLabelText('需求标题')).toHaveValue('我的修改');
  vi.mocked(api.updateRequirementFields).mockResolvedValue(
    requirementDetailFixture({ title: '我的修改', version: 3 }),
  );
  fireEvent.keyDown(screen.getByLabelText('需求标题'), { key: 'Enter' });
  await waitFor(() =>
    expect(api.updateRequirementFields).toHaveBeenLastCalledWith(
      tenantA,
      projectA,
      requirementA,
      expect.objectContaining({ title: '我的修改' }),
      2,
    ),
  );
});

it('recovers a lost transition response with the same body, version and key', async () => {
  vi.mocked(api.getRequirement).mockResolvedValue(requirementDetailFixture({ status: 'draft' }));
  vi.mocked(api.transitionRequirement)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(requirementDetailFixture({ status: 'confirmed' }));
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '状态（推进或回退）' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '已确认' }));
  await screen.findByText('提交结果待确认，请核对最新需求或重试原提交。');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '重试原提交' }));
  await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.transitionRequirement).mock.calls;
  expect(calls[1]).toEqual(calls[0]);
});

it('retains an in-flight transition through a page reload and refuses an expired retry', async () => {
  vi.mocked(api.getRequirement).mockResolvedValue(requirementDetailFixture({ status: 'draft' }));
  vi.mocked(api.transitionRequirement)
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockRejectedValueOnce(new Error('offline'));
  const page = harness();
  fireEvent.click(await screen.findByRole('button', { name: '状态（推进或回退）' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '已确认' }));
  await waitFor(() => expect(api.transitionRequirement).toHaveBeenCalledTimes(1));
  page.unmount();
  const firstRetry = harness();
  fireEvent.click(await screen.findByRole('button', { name: '重试原提交' }));
  await screen.findByText('提交结果待确认，请核对最新需求或重试原提交。');
  expect(api.transitionRequirement).toHaveBeenCalledTimes(2);
  expect(vi.mocked(api.transitionRequirement).mock.calls[1]).toEqual(
    vi.mocked(api.transitionRequirement).mock.calls[0],
  );
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7 * 24 * 60 * 60 * 1000);
  try {
    fireEvent.click(screen.getByRole('button', { name: '重试原提交' }));
    await screen.findByText('原提交已超过可重试期限，请加载最新需求核对结果。');
    expect(api.transitionRequirement).toHaveBeenCalledTimes(2);
    expect(sessionStorage.length).toBe(0);
  } finally {
    now.mockRestore();
    firstRetry.unmount();
  }
});

it('lets the user finish checking an uncertain delete when the requirement is gone', async () => {
  vi.mocked(api.deleteRequirement).mockRejectedValueOnce(new Error('offline'));
  harness();
  fireEvent.click(await screen.findByRole('button', { name: '更多操作' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '删除需求' }));
  fireEvent.click(await screen.findByRole('button', { name: '确认删除' }));
  await screen.findByText('提交结果待确认，请核对最新需求或重试原提交。');
  vi.mocked(api.getRequirement).mockRejectedValue(
    new ApiError(404, serverErrorCodes.NOT_FOUND, 'Missing'),
  );
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  fireEvent.click(screen.getByRole('button', { name: '核对最新需求' }));
  await screen.findByText('原删除结果无法确认');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));
  expect(sessionStorage.length).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: '结束核对并返回' }));
  await screen.findByRole('heading', { name: '需求列表' });
  expect(sessionStorage.length).toBe(0);
  expect(api.deleteRequirement).toHaveBeenCalledTimes(1);
});
