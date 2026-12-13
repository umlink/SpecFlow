import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { defectDialogPath, withoutDefectDialog } from '@/lib/defect-navigation';
import { paths } from '@/lib/paths';
import * as defectApi from '@/features/defects/api';
import * as api from './api';
import type { TestCase } from './schemas';
import { TestCaseDetailSheet } from './test-case-detail-sheet';
import { TestCaseExecutionStatusField } from './test-case-inline-fields';
import { useTestCaseInlineEdit } from './use-test-case-inline-edit';

vi.mock('@/features/projects/use-project-access', () => ({
  useProjectAccess: () => ({ canWrite: true }),
}));
vi.mock('@/components/business/markdown-preview', () => ({ MarkdownPreview: () => null }));
vi.mock('@/features/requirements/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/requirements/queries')>()),
  requirementDetailQuery: () => ({
    queryKey: ['linked-test-case-requirement'],
    queryFn: () => Promise.resolve({ title: '表单提交需求' }),
  }),
}));

const id = '01900000-0000-7000-8000-000000000001';
const owner = { id, displayName: '维护者' };
const row: TestCase = {
  id,
  code: 'FIX-C-1',
  projectId: id,
  requirementId: id,
  businessModule: null,
  assignee: owner,
  title: '提交表单',
  priority: 'P1',
  method: 'manual',
  state: 'active',
  executionStatus: 'pending',
  smokeStatus: 'pending',
  smokeNote: null,
  version: 0,
  createdBy: owner,
  updatedBy: owner,
  createdAt: '2026-11-18T00:00:00Z',
  updatedAt: '2026-11-18T00:00:00Z',
  preconditionMd: null,
  basisText: null,
  steps: [{ stepId: id, action: '点击提交', expected: '成功提示' }],
  sourceRefs: [],
};

it.each([true, false])(
  'hands off failure reporting only when execution save succeeds: %s',
  async (succeeds) => {
    let finishSave = () => {};
    const saved: TestCase = { ...row, executionStatus: 'failed', version: 1 };
    const write = vi.spyOn(api, 'setTestCaseExecutionStatus').mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          finishSave = () => {
            if (succeeds) resolve(saved);
            else reject(new ApiError(409, 1007, '状态已变化'));
          };
        }),
    );
    const report = vi.fn();
    function Harness() {
      const edit = useTestCaseInlineEdit({ tenantId: id, projectId: id, canWrite: true });
      return (
        <TestCaseExecutionStatusField
          row={row}
          edit={edit}
          tenantId={id}
          projectId={id}
          onFailed={report}
        />
      );
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      render(
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>,
      );
      const trigger = screen.getByRole('button', { name: '修改用例 FIX-C-1 的测试状态' });
      fireEvent.click(trigger);
      fireEvent.click(await screen.findByRole('menuitemradio', { name: '测试失败' }));
      await waitFor(() =>
        expect(write).toHaveBeenCalledWith(
          id,
          id,
          id,
          { version: 0, status: 'failed' },
          expect.any(String),
        ),
      );
      expect(report).not.toHaveBeenCalled();
      finishSave();
      await waitFor(() => expect(trigger).toBeEnabled());
      if (succeeds) expect(report).toHaveBeenCalledWith(saved);
      else expect(report).not.toHaveBeenCalled();
    } finally {
      write.mockRestore();
    }
  },
);

function renderTestCaseDetail(report = vi.fn(), source = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <TestCaseDetailSheet
            tenantId={id}
            projectId={id}
            caseId={id}
            onClose={() => {}}
            onCreateDefect={report}
          />
        ),
      },
    ],
    { initialEntries: [source] },
  );
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function mockRelatedDefects() {
  return vi.spyOn(defectApi, 'listDefects').mockResolvedValue({
    items: [],
    total: 0,
    pageInfo: { hasMore: false, nextCursor: null },
  });
}

it('validates the basis locally and clears it with a basis-only update', async () => {
  const original = { ...row, basisText: '需求验收 §2：提交后显示结果。' };
  const saved = { ...row, version: 1 };
  const read = vi
    .spyOn(api, 'getTestCase')
    .mockResolvedValue(saved)
    .mockResolvedValueOnce(original);
  const related = mockRelatedDefects();
  const write = vi.spyOn(api, 'updateTestCase').mockResolvedValue(saved);
  try {
    renderTestCaseDetail();
    expect(await screen.findByText(original.basisText)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '编辑依据' }));
    const input = screen.getByRole('textbox', { name: '依据' });
    const save = screen.getByRole('button', { name: '保存' });
    fireEvent.change(input, { target: { value: '字'.repeat(301) } });
    fireEvent.click(save);
    expect(screen.getByRole('alert')).toHaveTextContent('依据不能超过 300 个字符');
    expect(write).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.click(save);
    await waitFor(() => expect(write.mock.lastCall?.[3]).toEqual({ version: 0, basisText: null }));
    await waitFor(() => expect(screen.queryByText(original.basisText)).not.toBeInTheDocument());
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});

it('allows adding a blank step draft and validates it before saving', async () => {
  const read = vi.spyOn(api, 'getTestCase').mockResolvedValue(row);
  const related = mockRelatedDefects();
  const write = vi.spyOn(api, 'updateTestCase').mockResolvedValue({ ...row, version: 1 });
  try {
    renderTestCaseDetail();
    fireEvent.click(await screen.findByRole('button', { name: '编辑步骤与预期' }));
    fireEvent.click(screen.getByRole('button', { name: '添加步骤' }));
    const action = screen.getByRole('textbox', { name: '步骤 2 操作步骤' });
    const expected = screen.getByRole('textbox', { name: '步骤 2 预期结果' });
    expect(action).toHaveValue('');
    expect(expected).toHaveValue('');
    expect(write).not.toHaveBeenCalled();

    const save = screen.getByRole('button', { name: '保存' });
    fireEvent.click(save);
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('第 2 步');
    fireEvent.change(action, { target: { value: '再次提交表单' } });
    fireEvent.click(save);
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('预期至少 4 个字符');
    fireEvent.change(expected, { target: { value: '显示提交结果' } });
    fireEvent.click(save);

    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    const body = write.mock.lastCall?.[3];
    expect(body).toMatchObject({
      version: row.version,
      steps: [...row.steps, { action: '再次提交表单', expected: '显示提交结果' }],
    });
    expect(body?.steps?.[1]?.stepId).toEqual(expect.any(String));
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});

it('keeps step edits when opening a defect overlay and still blocks leaving the case', async () => {
  const read = vi.spyOn(api, 'getTestCase').mockResolvedValue(row);
  const related = mockRelatedDefects();
  const page = paths.testCases(id, id);
  const source = `${page}?caseId=${id}`;
  try {
    const router = renderTestCaseDetail(vi.fn(), source);
    expect(await screen.findByText('表单提交需求')).toBeVisible();
    expect(screen.getByRole('button', { name: '复制自测指令' })).toBeVisible();
    expect(screen.queryByRole('button', { name: '复制正式测试' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '复制冒烟自测' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '编辑步骤与预期' }));
    const step = screen.getByRole('textbox', { name: '步骤 1 操作步骤' });
    fireEvent.change(step, { target: { value: '编辑中的步骤' } });

    const overlay = defectDialogPath(id, id, id, source);
    await act(() => router.navigate(overlay));
    expect(router.state.location.pathname + router.state.location.search).toBe(overlay);
    await act(() => router.navigate(withoutDefectDialog(overlay), { replace: true }));
    expect(step).toHaveValue('编辑中的步骤');

    await act(() => router.navigate(page));
    expect(await screen.findByText('放弃未保存的修改？')).toBeVisible();
    expect(router.state.location.search).toBe(`?caseId=${id}`);
  } finally {
    read.mockRestore();
    related.mockRestore();
  }
});

it('asks for a fresh smoke note on status change and saves independently of formal testing', async () => {
  let current: TestCase = { ...row, smokeStatus: 'blocked', smokeNote: '缺少测试账号' };
  const read = vi.spyOn(api, 'getTestCase').mockImplementation(() => Promise.resolve(current));
  const related = mockRelatedDefects();
  const write = vi.spyOn(api, 'setTestCaseSmokeStatus').mockImplementation(() => {
    current = { ...current, smokeStatus: 'failed', smokeNote: '支付状态没有更新', version: 1 };
    return Promise.resolve(current);
  });
  const report = vi.fn();
  try {
    renderTestCaseDetail(report);
    fireEvent.click(await screen.findByRole('button', { name: '冒烟状态' }));
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '自测失败' }));
    const note = screen.getByRole('textbox', { name: '冒烟说明' });
    expect(note).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText('请填写冒烟说明。')).toBeVisible();
    expect(write).not.toHaveBeenCalled();
    fireEvent.change(note, { target: { value: ' 支付状态没有更新 ' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByRole('button', { name: '编辑冒烟说明' });
    expect(screen.getByText('支付状态没有更新')).toBeVisible();
    expect(write).toHaveBeenCalledWith(
      id,
      id,
      id,
      {
        version: row.version,
        status: 'failed',
        note: '支付状态没有更新',
      },
      expect.any(String),
    );
    expect(report).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});

it('saves smoke statuses without a required note directly from the dropdown', async () => {
  let current = row;
  const read = vi.spyOn(api, 'getTestCase').mockImplementation(() => Promise.resolve(current));
  const related = mockRelatedDefects();
  const write = vi.spyOn(api, 'setTestCaseSmokeStatus').mockImplementation(() => {
    current = { ...current, smokeStatus: 'passed', version: 1 };
    return Promise.resolve(current);
  });
  const report = vi.fn();
  try {
    renderTestCaseDetail(report);
    const trigger = await screen.findByRole('button', { name: '冒烟状态' });
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '自测通过' }));
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(trigger).toHaveTextContent('自测通过');
    expect(write).toHaveBeenCalledExactlyOnceWith(
      id,
      id,
      id,
      { version: 0, status: 'passed' },
      expect.any(String),
    );
    expect(screen.queryByRole('textbox', { name: '冒烟说明' })).not.toBeInTheDocument();
    expect(report).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});

it('keeps a stale smoke draft for reference and allows a fresh edit after cancel', async () => {
  const latest: TestCase = {
    ...row,
    steps: row.steps.map((step) => ({ ...step, expected: '显示支付完成' })),
    version: 1,
  };
  const read = vi
    .spyOn(api, 'getTestCase')
    .mockResolvedValue(latest)
    .mockResolvedValueOnce({
      ...row,
      smokeStatus: 'blocked',
      smokeNote: '缺少测试账号',
    });
  const related = mockRelatedDefects();
  const write = vi
    .spyOn(api, 'setTestCaseSmokeStatus')
    .mockRejectedValueOnce(new ApiError(409, 1007, '用例版本已变化'));

  try {
    renderTestCaseDetail();
    fireEvent.click(await screen.findByRole('button', { name: '编辑冒烟说明' }));
    fireEvent.change(screen.getByRole('textbox', { name: '冒烟说明' }), {
      target: { value: '已申请账号，仍在等待权限。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    fireEvent.click(await screen.findByRole('button', { name: '知道了' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看最新内容' }));
    fireEvent.click(await screen.findByRole('button', { name: '已核对，保留我的编辑' }));

    expect(await screen.findByText(/用例验证内容已更新/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: '冒烟说明' })).toHaveValue(
      '已申请账号，仍在等待权限。',
    );
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
    expect(write).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    const trigger = screen.getByRole('button', { name: '冒烟状态' });
    expect(trigger).toHaveTextContent('待冒烟');
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '验证受阻' }));
    expect(screen.getByRole('textbox', { name: '冒烟说明' })).toHaveValue('');
    expect(screen.getByRole('button', { name: '保存' })).toBeEnabled();
  } finally {
    read.mockRestore();
    related.mockRestore();
    write.mockRestore();
  }
});
