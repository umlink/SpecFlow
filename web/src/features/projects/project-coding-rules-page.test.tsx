import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { ProjectCodingRulesPage } from './project-coding-rules-page';
import type { ProjectCodingRules } from './project-coding-rules-api';
import { projectA, tenantA } from './project-fixtures.test-support';

const { readRules, saveRules } = vi.hoisted(() => ({
  readRules: vi.fn<() => Promise<ProjectCodingRules>>(),
  saveRules: vi.fn(),
}));
vi.mock('./project-coding-rules-api', () => ({
  maxCodingRulesLength: 20000,
  projectCodingRulesQuery: (tenantId: string, projectId: string) => ({
    queryKey: ['tenant', tenantId, 'project', projectId, 'coding-rules'],
    queryFn: () => readRules(),
  }),
  saveProjectCodingRules: saveRules,
}));
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    ariaLabel,
    disabled,
    value,
    onChange,
  }: {
    ariaLabel: string;
    disabled?: boolean;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label={ariaLabel}
      disabled={disabled}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
vi.mock('@/components/business/markdown-render', () => ({
  MarkdownPreview: ({ source }: { source: string }) => <div>{source}</div>,
}));

const initial: ProjectCodingRules = {
  contentMd: '# 现行规则',
  version: 1,
  canEdit: true,
  updatedAt: null,
  updatedBy: null,
};
beforeEach(() => {
  readRules.mockReset().mockResolvedValue(initial);
  saveRules.mockReset();
});

function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const user = userEvent.setup();
  const path = '/organizations/:tenantId/projects/:projectId/coding-rules';
  const router = createMemoryRouter([{ path, element: <ProjectCodingRulesPage /> }], {
    initialEntries: [`/organizations/${tenantA}/projects/${projectA}/coding-rules`],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return user;
}

describe('project coding rules', () => {
  it('shows the document and version without edit controls for a reader', async () => {
    readRules.mockResolvedValue({
      ...initial,
      canEdit: false,
      updatedBy: { id: '00000000-0000-4000-8000-000000000009', displayName: '林沐' },
    });
    mount();
    expect(await screen.findByText('# 现行规则')).toBeVisible();
    expect(screen.getByText('V1 · 最近修改人：林沐')).toBeVisible();
    expect(screen.queryByRole('button', { name: '编辑规则' })).not.toBeInTheDocument();
  });

  it('shows the initial version and prevents saving Markdown above the size limit', async () => {
    readRules.mockResolvedValue({ ...initial, contentMd: '', version: 0 });
    const user = mount();
    expect(await screen.findByText('V0 · 最近修改人：—')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '编辑规则' }));
    const editor = screen.getByRole('textbox', { name: 'Markdown 规则正文' });
    fireEvent.change(editor, { target: { value: 'a'.repeat(20001) } });
    expect(screen.getByText('规则正文最多 20000 字符。')).toBeVisible();
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(saveRules).not.toHaveBeenCalled();
  });

  it('clears the editor when a refresh denies read access', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = mount(client);
    await user.click(await screen.findByRole('button', { name: '编辑规则' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '# 我的草稿' } });
    readRules.mockRejectedValueOnce(new ApiError(403, serverErrorCodes.FORBIDDEN, 'Forbidden'));
    await act(() => client.invalidateQueries());
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('无法读取 AI 编程规则');
    expect(screen.queryByDisplayValue('# 我的草稿')).not.toBeInTheDocument();
    expect(
      client.getQueryData(['tenant', tenantA, 'project', projectA, 'coding-rules']),
    ).toBeUndefined();
    expect(screen.queryByText(initial.contentMd)).not.toBeInTheDocument();

    readRules.mockRejectedValueOnce(new Error('offline'));
    await act(() => client.invalidateQueries());
    expect(screen.queryByText(initial.contentMd)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '编辑规则' })).not.toBeInTheDocument();

    readRules.mockResolvedValueOnce({ ...initial, canEdit: false });
    await act(() => client.invalidateQueries());
    expect(await screen.findByText(initial.contentMd)).toBeVisible();
    expect(screen.queryByRole('button', { name: '编辑规则' })).not.toBeInTheDocument();
  });

  it('keeps Markdown on a conflict and saves only after the user reviews the latest version', async () => {
    const user = mount();
    const updated = { ...initial, contentMd: '# 其他人已保存', version: 2 };
    saveRules
      .mockRejectedValueOnce(new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'Conflict'))
      .mockResolvedValueOnce({ ...initial, contentMd: '# 我的草稿', version: 3 });
    await user.click(await screen.findByRole('button', { name: '编辑规则' }));
    const editor = screen.getByRole('textbox', { name: 'Markdown 规则正文' });
    await user.clear(editor);
    await user.type(editor, '# 我的草稿');
    await user.click(screen.getByRole('button', { name: '保存' }));
    const conflict = await screen.findByRole('alertdialog');
    expect(conflict).toHaveTextContent('规则已更新');
    await user.click(within(conflict).getByRole('button', { name: '知道了' }));
    expect(editor).toHaveValue('# 我的草稿');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

    readRules.mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByRole('button', { name: '查看最新内容' }));
    const failed = await screen.findByRole('alertdialog');
    await user.click(within(failed).getByRole('button', { name: '知道了' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Markdown 规则正文' })).toHaveValue('# 我的草稿');
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(saveRules).toHaveBeenCalledTimes(1);

    readRules.mockResolvedValue(updated);
    await user.click(screen.getByRole('button', { name: '查看最新内容' }));
    const review = await screen.findByRole('dialog', { name: '核对最新内容' });
    expect(within(review).getByDisplayValue('# 其他人已保存')).toBeVisible();
    await user.click(within(review).getByRole('button', { name: /已核对，保留我的编辑/ }));
    expect(saveRules).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(saveRules).toHaveBeenLastCalledWith(tenantA, projectA, {
        contentMd: '# 我的草稿',
        version: 2,
      }),
    );
    expect(await screen.findByText('V3 · 最近修改人：—')).toBeVisible();
  });
});
