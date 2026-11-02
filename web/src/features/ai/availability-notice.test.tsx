import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { getAiAvailability } from './availability';
import { AiAvailabilityNotice, aiFailureMessage } from './availability-notice';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
const tenantId = '00000000-0000-4000-8000-000000000001';
let role = 'member';
vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({ tenants: [{ id: tenantId, role }] }),
}));
// The production query closes over its API function, so supply query options at the module boundary.
vi.mock('./availability', async (original) => {
  const actual = await original<typeof import('./availability')>();
  const get = vi.fn();
  return {
    ...actual,
    getAiAvailability: get,
    aiAvailabilityQuery: () => ({
      queryKey: ['availability', tenantId],
      queryFn: get,
      retry: false,
    }),
  };
});
beforeEach(() => {
  role = 'member';
  vi.mocked(getAiAvailability)
    .mockReset()
    .mockResolvedValue({
      features: [{ feature: 'breakdown', available: false, reason: 'AI_NOT_CONFIGURED' }],
    });
});
function mount() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAvailabilityNotice tenantId={tenantId} feature="breakdown" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('AI availability recovery', () => {
  it('explains configuration to members without exposing a management link', async () => {
    mount();
    await screen.findByText(/尚未配置 AI 提供商、模型或上下文限制/);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/请联系组织管理员处理/)).toBeInTheDocument();
  });
  it('links administrators to the corresponding settings tab', async () => {
    role = 'admin';
    mount();
    expect(await screen.findByRole('link', { name: '前往 AI 设置' })).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/ai?tab=features`,
    );
  });
  it('distinguishes a failed check from missing configuration', async () => {
    vi.mocked(getAiAvailability).mockRejectedValue(new Error('network'));
    mount();
    await screen.findByText('AI 能力检查失败');
    expect(screen.queryByText(/尚未配置/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重新检查' })).toBeEnabled();
  });
  it('maps numeric failure codes separately from symbolic availability reasons', () => {
    expect(
      aiFailureMessage(new ApiError(429, serverErrorCodes.AI_QUOTA_EXCEEDED, 'quota')),
    ).toMatch(/额度/);
  });
});
