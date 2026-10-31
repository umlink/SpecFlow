import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { ApiError } from '@/lib/api/client';
import * as api from './api';
import { WeeklyReportGenerateDialog } from './weekly-report-generate-dialog';
import { readPendingReport } from './pending-report';

vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'user' } }) }));
const storageKey = 'aiflow.pending-report:user:tenant:project';
const range = { periodStart: '2026-10-26', periodEnd: '2026-10-31' };
const request = { requestId: 'request', status: 'success' as const, reportId: 'saved' };
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
});
function Probe() {
  return <p data-testid="location">{useLocation().pathname}</p>;
}
function harness() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <MemoryRouter>
        <WeeklyReportGenerateDialog
          tenantId="tenant"
          projectId="project"
          today="2026-10-31"
          disabledReason={null}
          open
          onOpenChange={vi.fn()}
        />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
it('shows a temporary preview and navigates only after the validated saved result', async () => {
  let finish: ((value: typeof request) => void) | undefined;
  vi.mocked(api.generateWeeklyReport).mockImplementation((_t, _p, _range, _key, stream) => {
    stream?.onProgress({ type: 'started', requestId: 'request' });
    stream?.onProgress({
      type: 'preview',
      progress: { summary: '临时正文', progress: '', risks: '', nextSteps: '' },
    });
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  harness();
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }));
  await screen.findByText('临时正文');
  expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/);
  expect(readPendingReport(storageKey)?.range).toEqual(range);
  expect(readPendingReport(storageKey)?.key).toBeTypeOf('string');
  await act(async () => {
    finish?.(request);
    await Promise.resolve();
  });
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/reports/saved'));
  expect(screen.queryByText('临时正文')).not.toBeInTheDocument();
  expect(sessionStorage.getItem(storageKey)).toBeNull();
});
it('stops the connection, cancels the owned request and preserves its key for recovery', async () => {
  vi.mocked(api.generateWeeklyReport).mockImplementation(
    (_t, _p, _r, _k, stream) =>
      new Promise((_resolve, reject) => {
        stream?.onProgress({ type: 'started', requestId: 'request' });
        stream?.signal.addEventListener('abort', () =>
          reject(new DOMException('Stopped', 'AbortError')),
        );
      }),
  );
  vi.mocked(api.cancelWeeklyReportRequest).mockResolvedValue({
    requestId: 'request',
    status: 'invalid',
  });
  harness();
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }));
  fireEvent.click(await screen.findByRole('button', { name: '停止生成' }));
  await screen.findByRole('button', { name: '回查原请求' });
  expect(api.cancelWeeklyReportRequest).toHaveBeenCalledWith('tenant', 'project', 'request');
  expect(screen.getByRole('button', { name: '生成周报' })).toBeDisabled();
  expect(sessionStorage.getItem(storageKey)).not.toBeNull();
});
it('restores the original range/key after remount and retries that key after a missing request', async () => {
  sessionStorage.setItem(storageKey, JSON.stringify({ key: 'original', range }));
  vi.mocked(api.getWeeklyReportRequestByKey).mockRejectedValue(new ApiError(404, 1004, 'missing'));
  vi.mocked(api.generateWeeklyReport).mockResolvedValue({
    requestId: null,
    status: 'empty',
    message: '暂无进展',
  });
  harness();
  expect(screen.getByLabelText('开始日期')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '回查原请求' }));
  await screen.findByText('请求尚未建立，可用原键重试。');
  expect(screen.getByLabelText('结束日期')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '生成周报' }));
  await waitFor(() => expect(api.generateWeeklyReport).toHaveBeenCalledOnce());
  expect(vi.mocked(api.generateWeeklyReport).mock.calls[0]?.slice(0, 4)).toEqual([
    'tenant',
    'project',
    range,
    'original',
  ]);
  expect(vi.mocked(api.generateWeeklyReport).mock.calls[0]?.[4]?.signal).toBeInstanceOf(
    AbortSignal,
  );
  await waitFor(() => expect(sessionStorage.getItem(storageKey)).toBeNull());
});
