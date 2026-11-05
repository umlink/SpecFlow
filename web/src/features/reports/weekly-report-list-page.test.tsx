import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import * as api from './api';
import { WeeklyReportListPage } from './weekly-report-list-page';
import type { ReportList } from './schemas';

vi.mock('./api');
let availabilityData: {
  features: { feature: string; available: boolean; reason: string | null }[];
};
vi.mock('@/features/ai/availability', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/ai/availability')>();
  return {
    ...actual,
    aiAvailabilityQuery: (tenantId: string) => ({
      queryKey: ['ai-availability', tenantId],
      queryFn: () => Promise.resolve(availabilityData),
    }),
  };
});
vi.mock('@/features/timesheets/queries', () => ({
  timePolicyQuery: () => ({
    queryKey: ['time-policy'],
    queryFn: () =>
      Promise.resolve({
        today: '2026-10-29',
        timezone: 'Asia/Shanghai',
        stepHours: '0.50',
        dailyMaxHours: '24.00',
        editWindowDays: 7,
        canManage: false,
        projectArchived: false,
      }),
  }),
}));

const tenantId = '01900000-0000-7000-8000-000000000002';
const projectId = '01900000-0000-7000-8000-000000000003';
const reportId = '01900000-0000-7000-8000-000000000031';

function reportList(overrides: Partial<ReportList> = {}): ReportList {
  return {
    items: [
      {
        id: reportId,
        periodStart: '2026-10-23',
        periodEnd: '2026-10-29',
        generatedAt: '2026-10-29T09:30:00.000Z',
        generatedBy: { id: '01900000-0000-7000-8000-000000000001', displayName: '演示负责人' },
        providerName: 'Example AI',
        model: 'demo-model',
        timezone: 'Asia/Shanghai',
        needsHumanReview: true,
      },
    ],
    total: 1,
    pageInfo: { hasMore: false, nextCursor: null },
    ...overrides,
  };
}
function availabilityWith(available: boolean, reason: string | null) {
  availabilityData = {
    features: [
      { feature: 'breakdown', available, reason },
      { feature: 'weekly_report', available, reason },
      { feature: 'risk_advice', available, reason },
    ],
  };
}
beforeEach(() => {
  vi.mocked(api.listWeeklyReports).mockReset().mockResolvedValue(reportList());
  vi.mocked(api.generateWeeklyReport).mockReset();
  availabilityWith(true, null);
});
function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}
function harness(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route
            path="/organizations/:tenantId/projects/:projectId/reports"
            element={<WeeklyReportListPage />}
          />
          <Route path="*" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
describe('weekly report list page', () => {
  it('lists history with range, generator and model', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    expect(await screen.findByText(/共 1 条周报历史 · 已加载 1 条/)).toBeInTheDocument();
    expect(screen.getByText('2026年10月23日 – 2026年10月29日')).toBeInTheDocument();
    expect(screen.getByText('演示负责人')).toBeInTheDocument();
    expect(screen.getByText('Example AI · demo-model')).toBeInTheDocument();
  });
  it('opens the report detail from the list', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    const row = await screen.findByRole('link', { name: /2026年10月23日 – 2026年10月29日/ });
    expect(row).toHaveAttribute(
      'href',
      `/organizations/${tenantId}/projects/${projectId}/reports/${reportId}`,
    );
    fireEvent.click(row);
    expect(await screen.findByTestId('location')).toHaveTextContent(
      `/organizations/${tenantId}/projects/${projectId}/reports/${reportId}`,
    );
  });
  it('disables generation and explains a disabled AI capability', async () => {
    availabilityWith(false, 'AI_DISABLED');
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    await screen.findByText('AI 当前不可用');
    expect(await screen.findByText(/组织尚未启用 AI/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /生成周报/ })).toBeDisabled();
  });
  it('keeps history visible when AI is unavailable', async () => {
    availabilityWith(false, 'AI_FEATURE_DISABLED');
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    await screen.findByText('AI 当前不可用');
    expect(await screen.findByText('演示负责人')).toBeInTheDocument();
  });
  it('opens the generate dialog when the capability is available', async () => {
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    const button = await screen.findByRole('button', { name: /生成周报/ });
    await screen.findByText('演示负责人');
    fireEvent.click(button);
    expect(await screen.findByRole('heading', { name: '生成项目周报' })).toBeInTheDocument();
    expect(screen.getByLabelText('开始日期')).toHaveValue('2026-10-26');
    expect(screen.getByLabelText('结束日期')).toHaveValue('2026-10-29');
  });
  it('explains an empty history', async () => {
    vi.mocked(api.listWeeklyReports).mockResolvedValue(reportList({ items: [], total: 0 }));
    harness(`/organizations/${tenantId}/projects/${projectId}/reports`);
    await screen.findByText('还没有周报');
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
