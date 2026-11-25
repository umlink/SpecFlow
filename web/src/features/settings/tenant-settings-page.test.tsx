import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import * as api from './api';
import { TenantSettingsPage } from './tenant-settings-page';
import type { TenantSettings } from './schemas';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
function settings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    developerAccessEnabled: false,
    name: '研发协作演示组织',
    timezone: 'Asia/Shanghai',
    timesheetStepHours: '0.50',
    timesheetDailyMaxHours: '12.00',
    timesheetEditWindowDays: 7,
    workdays: [1, 2, 3, 4, 5],
    standardDailyHours: '8.00',
    notificationDefaults: {
      task_assigned: true,
      status_changed: true,
      comment: true,
      mention: true,
      due_reminder: true,
    },
    version: 3,
    ...overrides,
  };
}
beforeEach(() => {
  vi.mocked(api.getTenantSettings).mockReset().mockResolvedValue(settings());
  vi.mocked(api.updateTenantSettings)
    .mockReset()
    .mockResolvedValue(settings({ version: 4 }));
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          [{ path: '/organizations/:tenantId/settings', element: <TenantSettingsPage /> }],
          { initialEntries: [`/organizations/${tenantId}/settings`] },
        )}
      />
    </QueryClientProvider>,
  );
  return client;
}
describe('tenant settings page', () => {
  it('keeps the title and tabs visible while checking access to settings', () => {
    vi.mocked(api.getTenantSettings).mockReturnValue(new Promise(() => undefined));
    harness();
    expect(screen.getByRole('heading', { name: '系统设置' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '正在加载组织设置' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '成员' }));
    expect(screen.getByRole('tab', { name: '成员' })).toHaveAttribute('aria-selected', 'true');
    expect(api.listTenantMembers).not.toHaveBeenCalled();
  });
  it('loads the current settings into the form', async () => {
    harness();
    expect(await screen.findByDisplayValue('研发协作演示组织')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Asia/Shanghai')).toBeInTheDocument();
    expect(screen.getByLabelText('周一')).toBeChecked();
    expect(screen.getByLabelText('周六')).not.toBeChecked();
  });
  it('loads and saves the organization defaults for both defect notification types', async () => {
    vi.mocked(api.getTenantSettings).mockResolvedValue(
      settings({ notificationDefaults: { defect_assigned: false } }),
    );
    harness();
    const assignment = await screen.findByRole('checkbox', { name: '默认开启缺陷指派' });
    const statusChange = screen.getByRole('checkbox', { name: '默认开启缺陷状态变更' });
    expect(screen.getAllByRole('checkbox', { name: /^默认开启/ })).toHaveLength(8);
    expect(assignment).not.toBeChecked();
    expect(statusChange).toBeChecked();

    fireEvent.click(statusChange);
    fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
    await waitFor(() => expect(api.updateTenantSettings).toHaveBeenCalledOnce());
    expect(
      vi.mocked(api.updateTenantSettings).mock.calls[0]?.[2].notificationDefaults,
    ).toMatchObject({
      defect_assigned: false,
      defect_status_changed: false,
    });
  });
  it('saves the independent developer access switch', async () => {
    harness();
    const toggle = await screen.findByRole('checkbox', { name: '允许 SpecFlow 接入' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: /保存设置/ }));
    await waitFor(() => expect(api.updateTenantSettings).toHaveBeenCalled());
    expect(vi.mocked(api.updateTenantSettings).mock.calls[0]?.[2].developerAccessEnabled).toBe(
      true,
    );
  });
  it('keeps saving disabled until something changes', async () => {
    harness();
    const save = await screen.findByRole('button', { name: /保存设置/ });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('组织名称'), { target: { value: '改名的组织' } });
    expect(save).toBeEnabled();
  });
  it('submits the edited values', async () => {
    harness();
    await screen.findByDisplayValue('研发协作演示组织');
    fireEvent.change(screen.getByLabelText('组织名称'), { target: { value: '改名的组织' } });
    fireEvent.click(screen.getByRole('button', { name: /保存设置/ }));
    await waitFor(() => expect(api.updateTenantSettings).toHaveBeenCalled());
    const [, , values] = vi.mocked(api.updateTenantSettings).mock.calls[0]!;
    expect(values.name).toBe('改名的组织');
  });
  it('preserves a draft after refresh failure and removes it after access loss', async () => {
    const { ApiError } = await import('@/lib/api/client');
    const client = harness();
    const input = await screen.findByDisplayValue('研发协作演示组织');
    fireEvent.change(input, { target: { value: '未保存组织名' } });
    vi.mocked(api.getTenantSettings).mockRejectedValue(new ApiError(500, 1006, '读取失败'));
    await act(() => client.refetchQueries());
    await screen.findByText('组织设置刷新失败');
    expect(input).toHaveValue('未保存组织名');
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByLabelText('组织名称')).toBe(input);
    vi.mocked(api.getTenantSettings).mockRejectedValue(new ApiError(403, 1003, 'denied'));
    await act(() => client.refetchQueries());
    await screen.findByText('无权访问组织设置');
    expect(screen.queryByDisplayValue('未保存组织名')).toBeNull();
  });
  it('reports a version conflict without losing the input', async () => {
    const { ApiError } = await import('@/lib/api/client');
    const { serverErrorCodes } = await import('@/lib/api/error-codes');
    vi.mocked(api.updateTenantSettings).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
    );
    harness();
    await screen.findByDisplayValue('研发协作演示组织');
    fireEvent.change(screen.getByLabelText('组织名称'), { target: { value: '改名的组织' } });
    fireEvent.click(screen.getByRole('button', { name: /保存设置/ }));
    expect(await screen.findByText(/设置已被其他人修改/)).toBeInTheDocument();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByDisplayValue('改名的组织')).toBeInTheDocument();
    vi.mocked(api.getTenantSettings).mockRejectedValue(new ApiError(503, 1006, '读取失败'));
    fireEvent.click(screen.getByRole('button', { name: '查看最新内容' }));
    await screen.findByText('最新内容加载失败，当前输入已保留，请重试。', {}, { timeout: 3000 });
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(screen.queryByText('组织设置刷新失败')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '知道了' }));
    expect(screen.getByDisplayValue('改名的组织')).toBeInTheDocument();
    expect(api.updateTenantSettings).toHaveBeenCalledTimes(1);
  });
  it('explains that members cannot read organisation settings', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.getTenantSettings).mockRejectedValue(new ApiError(403, 1003, 'denied'));
    harness();
    expect(await screen.findByText('无权访问组织设置')).toBeInTheDocument();
    expect(screen.getByText(/仅组织 Owner 与 Admin/)).toBeInTheDocument();
  });
});

it('asks before switching away from an unsaved settings form', async () => {
  harness();
  await screen.findByDisplayValue('研发协作演示组织');
  fireEvent.change(screen.getByLabelText('组织名称'), { target: { value: '未保存组织名' } });
  fireEvent.click(screen.getByRole('tab', { name: '成员' }));
  await screen.findByRole('dialog', { name: '放弃未保存的修改？' });
  fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
  expect(screen.getByLabelText('组织名称')).toHaveValue('未保存组织名');
});
