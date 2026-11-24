import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@/lib/api/client';
import { QueryClient } from '@tanstack/react-query';
import { defectKeys, recheckDefectRecord } from './queries';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { DefectInlineField } from './defect-inline-field';
import type { DefectDetail } from './schemas';
import * as api from './api';

vi.mock('./api');
vi.mock('@/hooks/use-unsaved-navigation', () => ({ UnsavedNavigation: () => null }));
vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    ariaLabel,
    value,
    onChange,
    disabled,
  }: {
    ariaLabel: string;
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
const defect: DefectDetail = {
  id: 'defect',
  code: 'DEMO-D-1',
  projectId: 'project',
  title: '列表快捷操作',
  status: 'reported',
  resolution: null,
  severity: 'medium',
  scene: 'offline',
  category: null,
  priority: 'P2',
  reporter: { id: 'reporter', displayName: '报告人' },
  assignee: null,
  createdBy: { id: 'reporter', displayName: '报告人' },
  requirement: null,

  requirementSnapshot: null,

  source: null,

  version: 8,
  createdAt: '2026-11-16T00:00:00Z',
  updatedAt: '2026-11-16T00:00:00Z',
  descriptionMd: null,
  resolutionReasonMd: null,
  latestFix: null,
  startedAt: null,
  fixedAt: null,
  closedAt: null,
};
const refresh = vi.fn<(id: string) => Promise<void>>();
const saved = vi.fn<(detail: DefectDetail) => Promise<void>>();
beforeEach(() => {
  refresh.mockReset().mockResolvedValue(undefined);
  saved.mockReset().mockResolvedValue(undefined);
  vi.mocked(api.updateDefect)
    .mockReset()
    .mockResolvedValue({ ...defect, version: 9 });
  vi.mocked(api.transitionDefect)
    .mockReset()
    .mockResolvedValue({ ...defect, version: 9 });
});
function field(
  kind: 'status' | 'scene' | 'priority' | 'severity',
  overrides: Partial<DefectDetail> = {},
  disabled = false,
) {
  return render(
    <DefectInlineField
      tenantId="tenant"
      projectId="project"
      defect={{ ...defect, ...overrides }}
      field={kind}
      disabled={disabled}
      onRefresh={refresh}
      onSaved={saved}
    />,
  );
}
function open() {
  fireEvent.click(screen.getByRole('button', { name: /修改缺陷/ }));
}

it('updates priority directly with the row version and full priority labels', async () => {
  field('priority');
  open();
  fireEvent.click(await screen.findByRole('menuitem', { name: /P0/ }));
  await waitFor(() =>
    expect(api.updateDefect).toHaveBeenCalledWith('tenant', 'project', 'defect', {
      version: 8,
      priority: 'P0',
    }),
  );
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  expect(refresh).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows the pending update and restores the control while the list synchronizes', async () => {
  let finish: (detail: DefectDetail) => void = () => undefined;
  vi.mocked(api.updateDefect).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  field('priority');
  open();
  fireEvent.click(await screen.findByRole('menuitem', { name: /P0/ }));
  const trigger = screen.getByRole('button', { name: /修改缺陷/ });
  expect(trigger).toBeDisabled();
  expect(trigger).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('status', { name: '更新中' })).toBeInTheDocument();
  fireEvent.click(trigger);
  expect(api.updateDefect).toHaveBeenCalledOnce();
  finish({ ...defect, priority: 'P0', version: 9 });
  await waitFor(() => expect(trigger).toBeEnabled());
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ version: 9 }));
  expect(refresh).not.toHaveBeenCalled();
});
it('only offers allowed status transitions and directly starts processing', async () => {
  field('status');
  open();
  expect(await screen.findByRole('menuitem', { name: '处理中' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: '已修复' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: '已重开' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: '处理中' }));
  await waitFor(() =>
    expect(api.transitionDefect).toHaveBeenCalledWith(
      'tenant',
      'project',
      'defect',
      { version: 8, to: 'in_progress' },
      expect.any(String),
    ),
  );
});

it('confirms a required resolution and explanation before closing a defect', async () => {
  field('status');
  open();
  fireEvent.click(await screen.findByRole('menuitem', { name: '已关闭' }));
  await screen.findByRole('dialog');
  expect(api.transitionDefect).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '确认关闭缺陷' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '处理结论' }));
  fireEvent.click(await screen.findByRole('menuitemradio', { name: '不是问题' }));
  fireEvent.change(screen.getByLabelText('处理说明'), { target: { value: '已核对现有规则' } });
  fireEvent.click(screen.getByRole('button', { name: '确认关闭缺陷' }));
  await waitFor(() =>
    expect(api.transitionDefect).toHaveBeenCalledWith(
      'tenant',
      'project',
      'defect',
      { version: 8, to: 'closed', resolution: 'not_a_bug', reasonMd: '已核对现有规则' },
      expect.any(String),
    ),
  );
});

it.each([
  ['version conflict', new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict')],
  ['unknown network result', new Error('network')],
])(
  'retains input and requires a refresh after %s without retrying writes',
  async (_name, error) => {
    vi.mocked(api.transitionDefect).mockRejectedValueOnce(error);
    field('status', { status: 'in_progress' });
    open();
    fireEvent.click(await screen.findByRole('menuitem', { name: '待需求设计' }));
    fireEvent.change(screen.getByLabelText('处理说明'), { target: { value: '待确认的调整依据' } });
    fireEvent.click(screen.getByRole('button', { name: '确认流转' }));
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    await screen.findByRole('button', { name: '刷新列表后重新选择' });
    expect(screen.getByLabelText('处理说明')).toHaveValue('待确认的调整依据');
    expect(api.transitionDefect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: '确认流转' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '刷新列表后重新选择' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(api.transitionDefect).toHaveBeenCalledTimes(1);
  },
);

it('reports each failed refresh after dismissal without repeating the write or discarding input', async () => {
  vi.mocked(api.transitionDefect).mockRejectedValueOnce(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
  );
  const cache = new QueryClient();
  const detailKey = defectKeys.detail('tenant', 'project', 'defect');
  cache.setQueryData(detailKey, defect, { updatedAt: 1 });
  vi.mocked(api.getDefect).mockRejectedValue(new Error('offline'));
  refresh.mockImplementation((id) => recheckDefectRecord(cache, 'tenant', 'project', id));
  field('status', { status: 'in_progress' });
  open();
  fireEvent.click(await screen.findByRole('menuitem', { name: '待需求设计' }));
  fireEvent.change(screen.getByLabelText('处理说明'), { target: { value: '待核对的说明' } });
  fireEvent.click(screen.getByRole('button', { name: '确认流转' }));
  await screen.findByRole('alertdialog');
  fireEvent.click(screen.getByRole('button', { name: '知道了' }));

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    fireEvent.click(screen.getByRole('button', { name: '刷新列表后重新选择' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      '刷新缺陷未完成，当前输入已保留，请重试。',
    );
    expect(refresh).toHaveBeenCalledTimes(attempt);
    expect(api.getDefect).toHaveBeenCalledTimes(attempt);
    expect(cache.getQueryData(detailKey)).toEqual(defect);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByLabelText('处理说明')).toHaveValue('待核对的说明');
    expect(api.transitionDefect).toHaveBeenCalledTimes(1);
    expect(api.updateDefect).not.toHaveBeenCalled();
  }
});

it('disables inline changes for archived or unauthorized rows', () => {
  field('status', {}, true);
  expect(screen.getByRole('button', { name: /修改缺陷/ })).toBeDisabled();
  expect(api.transitionDefect).not.toHaveBeenCalled();
});
