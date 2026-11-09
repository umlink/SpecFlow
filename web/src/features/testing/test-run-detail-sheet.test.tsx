import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { TestRunDetailSheet } from './test-run-detail-sheet';
import * as api from './api';
import { runDetailSchema, type RunDetail } from './schemas';

vi.mock('@/components/business/markdown-editor', () => ({
  MarkdownEditor: ({
    value,
    onChange,
    ariaLabel,
    disabled,
  }: {
    value: string;
    onChange: (value: string) => void;
    ariaLabel: string;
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

vi.mock('./api', async (original) => ({
  ...(await original<typeof import('./api')>()),
  getRun: vi.fn(),
  submitHumanResult: vi.fn(),
}));

const id = '01900000-0000-7000-8000-000000000001';
const stepId = '01900000-0000-7000-8000-000000000002';
const frozenSteps = [
  { stepId: 'step-open', action: '打开页面', expected: '正确显示表单' },
  { stepId, action: '提交表单', expected: '显示保存成功提示' },
];
function run(overrides: Partial<RunDetail> = {}) {
  return runDetailSchema.parse({
    id,
    projectId: id,
    requirementId: id,
    basisId: id,
    channel: 'human',
    origin: 'web',
    ownerId: id,
    status: 'running',
    version: 1,
    context: { environmentId: 'staging' },
    itemCount: 1,
    iterationId: null,
    iterationName: null,
    createdAt: '2026-11-01T00:00:00Z',
    startedAt: '2026-11-01T00:00:00Z',
    finishedAt: null,
    validity: 'current',
    resultCounts: { not_run: 1 },
    items: [
      {
        id,
        caseId: id,
        caseCode: 'FIX-C-1',
        caseTitle: '保存场景',
        caseVersion: 0,
        clarityRevision: 0,
        steps: frozenSteps,
        status: 'not_run',
        version: 0,
        observedMd: null,
        failedStepId: null,
        evidence: null,
        startedAt: null,
        finishedAt: null,
        outdated: false,
      },
    ],
    ...overrides,
  });
}
function harness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const router = createMemoryRouter([
    {
      path: '/',
      element: <TestRunDetailSheet tenantId={id} projectId={id} runId={id} onClose={() => {}} />,
    },
  ]);
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.mocked(api.getRun).mockReset().mockResolvedValue(run());
  vi.mocked(api.submitHumanResult).mockReset().mockResolvedValue({ status: 'failed', version: 1 });
});

it('selects the frozen step and submits its stable ID with the observation and evidence', async () => {
  const user = userEvent.setup();
  harness();
  await screen.findByText('FIX-C-1 · 保存场景');
  expect(screen.getByText('显示保存成功提示')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '失败' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('保存场景 实际观察'), {
    target: { value: '提交后没有成功提示' },
  });
  fireEvent.change(screen.getByLabelText('证据引用'), {
    target: { value: 'logs/save.txt, https://example.test/evidence' },
  });
  await user.click(screen.getByRole('button', { name: '失败步骤（标记失败时必选）' }));
  await user.click(await screen.findByRole('menuitemradio', { name: '步骤 2：提交表单' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '失败' })).toBeEnabled());
  expect(screen.getByLabelText('保存场景 实际观察')).toHaveValue('提交后没有成功提示');
  fireEvent.click(screen.getByRole('button', { name: '失败' }));
  await waitFor(() =>
    expect(api.submitHumanResult).toHaveBeenCalledWith(
      id,
      id,
      id,
      id,
      {
        status: 'failed',
        version: 0,
        observedMd: '提交后没有成功提示',
        failedStepId: stepId,
        evidence: { refs: ['logs/save.txt', 'https://example.test/evidence'] },
      },
      expect.any(String),
    ),
  );
});

it.each([
  { channel: 'human' as const, status: 'finished' as const, outdated: false },
  { channel: 'ai' as const, status: 'finished' as const, outdated: true },
  { channel: 'human' as const, status: 'running' as const, outdated: false },
])(
  'keeps stored $channel observations and evidence visible in a $status run (outdated=$outdated)',
  async ({ channel, status, outdated }) => {
    const detail = run();
    vi.mocked(api.getRun).mockResolvedValue(
      run({
        channel,
        status,
        validity: outdated ? 'outdated' : 'current',
        items: detail.items.map((item) => ({
          ...item,
          status: 'failed',
          outdated,
          observedMd: '**实际观察**：提交后未出现提示',
          failedStepId: stepId,
          evidence: {
            refs: ['https://example.test/evidence', 'logs/save.txt', 'javascript:alert(1)'],
            notesMd: '证据备注：浏览器日志',
          },
        })),
      }),
    );
    harness();
    expect(await screen.findByText('实际观察', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('失败步骤：步骤 2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://example.test/evidence' })).toHaveAttribute(
      'href',
      'https://example.test/evidence',
    );
    expect(screen.getByText('logs/save.txt')).toBeInTheDocument();
    expect(screen.getByText('证据备注：浏览器日志')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'javascript:alert(1)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  },
);
