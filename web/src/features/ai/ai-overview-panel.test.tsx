import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as api from './api';
import { AiOverviewPanel } from './ai-overview-panel';

vi.mock('./api');

const tenantId = '01900000-0000-7000-8000-000000000002';
const availability = [
  { feature: 'breakdown', available: false, reason: 'AI_DISABLED' },
  { feature: 'weekly_report', available: false, reason: 'AI_DISABLED' },
  { feature: 'risk_advice', available: false, reason: 'AI_DISABLED' },
  { feature: 'requirement_analysis', available: false, reason: 'AI_DISABLED' },
  { feature: 'test_case_generation', available: false, reason: 'AI_DISABLED' },
  { feature: 'test_case_impact_analysis', available: false, reason: 'AI_DISABLED' },
  { feature: 'test_case_increment_generation', available: false, reason: 'AI_DISABLED' },
];
beforeEach(() => {
  vi.mocked(api.getAiSettings).mockReset().mockResolvedValue({
    aiEnabled: false,
    allowTimeAggregationExternal: false,
    aiMonthlyQuota: 1000000,
    version: 1,
  });
  vi.mocked(api.updateAiSettings).mockReset().mockResolvedValue({
    aiEnabled: true,
    allowTimeAggregationExternal: false,
    aiMonthlyQuota: 1000000,
    version: 2,
  });
});
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AiOverviewPanel tenantId={tenantId} availability={availability} />
    </QueryClientProvider>,
  );
}
describe('ai overview panel', () => {
  it('shows the master switches and why each capability is unavailable', async () => {
    harness();
    expect(await screen.findByLabelText('启用 AI 能力')).not.toBeChecked();
    expect(screen.getByLabelText('允许工时聚合外发')).not.toBeChecked();
    expect(screen.getAllByText('不可用')).toHaveLength(7);
    expect(screen.getAllByText('AI_DISABLED')).toHaveLength(7);
    expect(screen.getByLabelText('月度 token 上限')).toHaveValue(1000000);
  });
  it('saves the master switch', async () => {
    harness();
    const toggle = await screen.findByLabelText('启用 AI 能力');
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(api.updateAiSettings).toHaveBeenCalled());
    const [, settings, values] = vi.mocked(api.updateAiSettings).mock.calls[0]!;
    expect(settings.version).toBe(1);
    expect(values.aiEnabled).toBe(true);
    expect(await screen.findByText('AI 设置已保存')).toBeInTheDocument();
  });
});

// jsdom has no layout viewport; exercise every row while browser tests cover virtualization.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => 40 + count * 56,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        size: 56,
        start: 40 + index * 56,
        end: 40 + (index + 1) * 56,
      })),
  }),
}));
