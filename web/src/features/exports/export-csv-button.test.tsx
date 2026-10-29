import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as api from './api';
import { ExportCsvButton } from './export-csv-button';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
beforeEach(() => {
  vi.mocked(api.downloadExport).mockReset().mockResolvedValue(undefined);
});
describe('export csv button', () => {
  it('downloads the project csv', async () => {
    render(
      <ExportCsvButton
        tenantId={tenantId}
        projectId={projectId}
        kind="tasks"
        label="导出任务 CSV"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出任务 CSV/ }));
    await waitFor(() =>
      expect(api.downloadExport).toHaveBeenCalledWith(tenantId, projectId, 'tasks', undefined),
    );
  });
  it('passes the date range for time entry exports', async () => {
    render(
      <ExportCsvButton
        tenantId={tenantId}
        projectId={projectId}
        kind="time-entries"
        label="导出工时 CSV"
        range={{ startDate: '2026-10-23', endDate: '2026-10-29' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出工时 CSV/ }));
    await waitFor(() =>
      expect(api.downloadExport).toHaveBeenCalledWith(tenantId, projectId, 'time-entries', {
        startDate: '2026-10-23',
        endDate: '2026-10-29',
      }),
    );
  });
  it('surfaces a permission failure instead of failing silently', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.downloadExport).mockRejectedValue(new ApiError(403, 1003, 'denied'));
    render(
      <ExportCsvButton
        tenantId={tenantId}
        projectId={projectId}
        kind="time-entries"
        label="导出工时 CSV"
        range={{ startDate: '2026-10-23', endDate: '2026-10-29' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /导出工时 CSV/ }));
    expect(await screen.findByText('当前角色无权导出该内容。')).toBeInTheDocument();
  });
});
