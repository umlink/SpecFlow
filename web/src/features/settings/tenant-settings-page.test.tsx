import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import * as api from './api';
import { TenantSettingsPage } from './tenant-settings-page';
import { settingsPatch, thresholdFraction, thresholdPercent } from './schemas';
import type { TenantSettings } from './schemas';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
function settings(overrides: Partial<TenantSettings> = {}): TenantSettings {
  return {
    developerAccessEnabled: false,
    name: '研发协作演示组织',
    timezone: 'Asia/Shanghai',
    riskOverloadTaskCount: 5,
    riskOverloadHours: '40.00',
    riskDueSoonDays: 7,
    riskCompletionThreshold: '0.8000',
    riskOvertimeMultiplier: '1.20',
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
      weekly_report: true,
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
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider
        router={createMemoryRouter(
          [{ path: '/organizations/:tenantId/settings', element: <TenantSettingsPage /> }],
          { initialEntries: [`/organizations/${tenantId}/settings`] },
        )}
      />
    </QueryClientProvider>,
  );
}
describe('tenant settings page', () => {
  it('loads the current settings into the form', async () => {
    harness();
    expect(await screen.findByDisplayValue('研发协作演示组织')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Asia/Shanghai')).toBeInTheDocument();
    expect(screen.getByLabelText('完成率阈值（%）')).toHaveValue(80);
    expect(screen.getByLabelText('过载任务数阈值')).toHaveValue(5);
    expect(screen.getByLabelText('周一')).toBeChecked();
    expect(screen.getByLabelText('周六')).not.toBeChecked();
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
    fireEvent.change(screen.getByLabelText('完成率阈值（%）'), { target: { value: '65' } });
    fireEvent.click(screen.getByRole('button', { name: /保存设置/ }));
    await waitFor(() => expect(api.updateTenantSettings).toHaveBeenCalled());
    const [, , values] = vi.mocked(api.updateTenantSettings).mock.calls[0]!;
    expect(values.name).toBe('改名的组织');
    expect(values.riskCompletionThresholdPercent).toBe(65);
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
    expect(screen.getByDisplayValue('改名的组织')).toBeInTheDocument();
  });
  it('explains that members cannot read organisation settings', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.getTenantSettings).mockRejectedValue(new ApiError(403, 1003, 'denied'));
    harness();
    expect(await screen.findByText('无权访问组织设置')).toBeInTheDocument();
    expect(screen.getByText(/仅组织 Owner 与 Admin/)).toBeInTheDocument();
  });
});
describe('settings payload', () => {
  it('converts the completion threshold percent into a four-decimal fraction', () => {
    expect(thresholdPercent('0.8000')).toBe(80);
    expect(thresholdFraction(65)).toBe('0.6500');
    const patch = settingsPatch(settings(), {
      developerAccessEnabled: false,
      name: '  改名  ',
      timezone: ' Asia/Tokyo ',
      riskOverloadTaskCount: 6,
      riskOverloadHours: '42.50',
      riskDueSoonDays: 5,
      riskCompletionThresholdPercent: 65,
      riskOvertimeMultiplier: '1.30',
      timesheetStepHours: '0.25',
      timesheetDailyMaxHours: '10',
      timesheetEditWindowDays: 5,
      workdays: [5, 1, 3],
      standardDailyHours: '7.5',
      notificationDefaults: { comment: false },
    });
    expect(patch.version).toBe(3);
    expect(patch.name).toBe('改名');
    expect(patch.timezone).toBe('Asia/Tokyo');
    expect(patch.riskCompletionThreshold).toBe('0.6500');
    expect(patch.workdays).toEqual([1, 3, 5]);
    expect(patch.notificationDefaults).toEqual({ comment: false });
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
