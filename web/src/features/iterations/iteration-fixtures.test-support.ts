import type {
  Burndown,
  ClosePreview,
  CloseRecord,
  IterationDetail,
  IterationOption,
  IterationSummaryMeasured,
} from './schemas';

export const tenantA = '00000000-0000-4000-8000-000000000001';
export const projectA = '00000000-0000-4000-8000-000000000010';
export const iterationA = '00000000-0000-4000-8000-000000000030';
export const memberA = '00000000-0000-4000-8000-000000000003';
export const summaryFixture = (
  overrides: Partial<IterationSummaryMeasured> = {},
): IterationSummaryMeasured => ({
  taskCount: 5,
  completedCount: 2,
  cancelledCount: 1,
  remainingCount: 2,
  unestimatedCount: 1,
  requirementCount: 2,
  completedRequirementCount: 1,
  cancelledRequirementCount: 0,
  remainingRequirementCount: 1,
  requirementCompletionRate: '0.5000',
  estimateHours: '16.00',
  actualHours: '9.50',
  cancelledActualHours: '1.00',
  timeBasis: 'task_work_date_range',
  dateRange: { startDate: '2026-10-02', endDate: '2026-10-29' },
  statsAsOf: '2026-10-29T02:00:00Z',
  nonExclusive: true,
  timezone: 'Asia/Shanghai',
  ...overrides,
});
export const iterationOption = (overrides: Partial<IterationOption> = {}): IterationOption => ({
  id: iterationA,
  code: 'FLOW-I-1',
  name: '迭代一',
  status: 'active',
  plannedStartDate: '2026-10-01',
  plannedEndDate: '2026-10-31',
  actualStartedAt: '2026-10-02T00:00:00Z',
  actualEndedAt: null,
  version: 0,
  currentExecution: { startedAt: '2026-10-02T00:00:00Z', endedAt: null, closeSeq: null },
  requirementCount: 2,
  taskCount: 5,
  ...overrides,
});
export const iterationDetailFixture = (
  overrides: Partial<IterationDetail> = {},
): IterationDetail => ({
  ...iterationOption(),
  goalMd: '本迭代完成统一登录体验的第一阶段。',
  summary: summaryFixture(),
  ...overrides,
});
export const closePreviewFixture = (overrides: Partial<ClosePreview> = {}): ClosePreview => ({
  version: 0,
  summaryHash: 'a'.repeat(64),
  summary: summaryFixture(),
  ...overrides,
});
export const closeRecordFixture = (overrides: Partial<CloseRecord> = {}): CloseRecord => ({
  id: '00000000-0000-4000-8000-000000000080',
  closeSeq: 1,
  executionStartedAt: '2026-10-02T00:00:00Z',
  executionEndedAt: '2026-10-28T16:00:00Z',
  completedCount: 2,
  cancelledCount: 1,
  remainingCount: 2,
  requirementCount: 2,
  completedRequirementCount: 1,
  cancelledRequirementCount: 0,
  remainingRequirementCount: 1,
  estimateHours: '16.00',
  actualHours: '9.50',
  ...overrides,
});
export const burndownFixture = (overrides: Partial<Burndown> = {}): Burndown => ({
  unit: 'tasks',
  historyInsufficient: false,
  plannedOverdue: false,
  points: [
    { date: '2026-10-02', remaining: 5 },
    { date: '2026-10-03', remaining: 4 },
    { date: '2026-10-05', remaining: 4 },
    { date: '2026-10-08', remaining: 2 },
  ],
  idealPoints: [
    { date: '2026-10-02', remaining: 5 },
    { date: '2026-10-08', remaining: 3.5 },
    { date: '2026-10-31', remaining: 0 },
  ],
  ...overrides,
});
