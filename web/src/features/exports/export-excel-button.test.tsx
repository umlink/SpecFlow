import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as api from './api';
import { ExportExcelButton } from './export-excel-button';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
beforeEach(() => {
  vi.mocked(api.downloadExport).mockReset().mockResolvedValue(undefined);
});
describe('export Excel button', () => {
  it('downloads the project Excel workbook', async () => {
    render(
      <ExportExcelButton
        tenantId={tenantId}
        projectId={projectId}
        kind="tasks"
        label="导出任务 Excel"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出任务 Excel/ }));
    await waitFor(() =>
      expect(api.downloadExport).toHaveBeenCalledWith(
        tenantId,
        projectId,
        expect.objectContaining({ kind: 'tasks' }),
        expect.any(AbortSignal),
      ),
    );
  });
  it('passes the date range for time entry exports', async () => {
    render(
      <ExportExcelButton
        tenantId={tenantId}
        projectId={projectId}
        kind="time-entries"
        label="导出工时 Excel"
        filters={{ startDate: '2026-10-23', endDate: '2026-10-29' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出工时 Excel/ }));
    await waitFor(() =>
      expect(api.downloadExport).toHaveBeenCalledWith(
        tenantId,
        projectId,
        expect.objectContaining({
          kind: 'time-entries',
          filters: {
            startDate: '2026-10-23',
            endDate: '2026-10-29',
          },
        }),
        expect.any(AbortSignal),
      ),
    );
  });
  it('surfaces a permission failure instead of failing silently', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.downloadExport).mockRejectedValue(new ApiError(403, 1003, 'denied'));
    render(
      <ExportExcelButton
        tenantId={tenantId}
        projectId={projectId}
        kind="time-entries"
        label="导出工时 Excel"
        filters={{ startDate: '2026-10-23', endDate: '2026-10-29' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出工时 Excel/ }));
    expect(await screen.findByText('当前角色无权导出该内容。')).toBeInTheDocument();
  });
  it('captures current filters on click and aborts an in-flight export after switching projects', async () => {
    let finish = () => {};
    vi.mocked(api.downloadExport).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { rerender } = render(
      <ExportExcelButton
        tenantId={tenantId}
        projectId={projectId}
        kind="tasks"
        label="导出任务 Excel"
        filters={{ priority: 'P1', unassigned: 'true' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出任务 Excel/ }));
    const call = vi.mocked(api.downloadExport).mock.calls[0];
    expect(call?.[2]).toEqual(
      expect.objectContaining({ filters: { priority: 'P1', unassigned: 'true' } }),
    );
    expect(screen.getByRole('button', { name: /导出任务 Excel/ })).toBeDisabled();
    rerender(
      <ExportExcelButton
        tenantId={tenantId}
        projectId="other-project"
        kind="tasks"
        label="导出任务 Excel"
        filters={{ priority: 'P2' }}
      />,
    );
    expect(call?.[3]?.aborted).toBe(true);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });
  it('shows the server explanation when the export exceeds its size limit', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.downloadExport).mockRejectedValue(
      new ApiError(413, 1521, 'Excel export exceeds the size limit.'),
    );
    render(
      <ExportExcelButton
        tenantId={tenantId}
        projectId={projectId}
        kind="tasks"
        label="导出任务 Excel"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出任务 Excel/ }));
    expect(
      await screen.findByText('导出数据超过大小限制，请缩小筛选范围后重试。'),
    ).toBeInTheDocument();
  });
});
