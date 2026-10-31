import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import * as api from '@/features/ai/api';
import { RiskAdviceButton } from './risk-advice-button';
vi.mock('@/features/ai/api');
vi.mock('@/features/ai/availability', async (original) => ({
  ...(await original<typeof import('@/features/ai/availability')>()),
  aiAvailabilityQuery: () => ({
    queryKey: ['availability'],
    queryFn: () =>
      Promise.resolve({ features: [{ feature: 'risk_advice', available: true, reason: null }] }),
  }),
}));
beforeEach(() => vi.resetAllMocks());
function harness(dataAsOf = '2026-10-31T00:00:00Z') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <RiskAdviceButton
        tenantId="tenant"
        projectId="project"
        riskType="blocked"
        subjectId="task"
        dataAsOf={dataAsOf}
      />
    </QueryClientProvider>,
  );
}
it('shows only a temporary preview, aborts and then requires a request lookup', async () => {
  vi.mocked(api.requestRiskAdvice).mockImplementation(
    (_t, _p, _body, _key, stream) =>
      new Promise((_resolve, reject) => {
        stream?.onProgress({ type: 'started', requestId: 'request' });
        stream?.onProgress({
          type: 'preview',
          progress: {
            riskExplanation: '临时风险解释',
            actions: ['先澄清阻塞'],
            schedulingBasis: '',
            questions: [],
          },
        });
        stream?.signal.addEventListener('abort', () =>
          reject(new DOMException('Stopped', 'AbortError')),
        );
      }),
  );
  vi.mocked(api.cancelRiskAdviceRequest).mockResolvedValue({
    requestId: 'request',
    status: 'invalid',
  });
  harness();
  await waitFor(() => expect(screen.getByRole('button', { name: 'AI 建议' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'AI 建议' }));
  await screen.findByText(/临时风险解释/);
  expect(screen.queryByText('建议优先级 P1')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
  await screen.findByRole('button', { name: '回查原请求' });
  expect(screen.queryByText(/临时风险解释/)).not.toBeInTheDocument();
  expect(api.cancelRiskAdviceRequest).toHaveBeenCalledWith('tenant', 'project', 'request');
});
it('keeps the original idempotency key after a transport error and a missing lookup', async () => {
  vi.mocked(api.requestRiskAdvice).mockRejectedValue(new TypeError('connection lost'));
  vi.mocked(api.getRiskAdviceRequest).mockRejectedValue(new ApiError(404, 1004, 'missing'));
  harness();
  await waitFor(() => expect(screen.getByRole('button', { name: 'AI 建议' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'AI 建议' }));
  fireEvent.click(await screen.findByRole('button', { name: '回查原请求' }));
  await screen.findByText('请求尚未建立，可用原键重试。');
  fireEvent.click(screen.getByRole('button', { name: '重新生成建议' }));
  await waitFor(() => expect(api.requestRiskAdvice).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.requestRiskAdvice).mock.calls;
  expect(calls[1]?.[3]).toBe(calls[0]?.[3]);
  expect(calls[1]?.[2]).toEqual(calls[0]?.[2]);
});
