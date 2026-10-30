import type { RequirementDetail, RequirementSummary } from './schemas';

export const tenantA = '00000000-0000-4000-8000-000000000001';
export const projectA = '00000000-0000-4000-8000-000000000010';
export const iterationA = '00000000-0000-4000-8000-000000000030';
export const requirementA = '00000000-0000-4000-8000-000000000040';
export const memberA = '00000000-0000-4000-8000-000000000003';
export const memberB = '00000000-0000-4000-8000-000000000004';
export const requirementSummary = (
  overrides: Partial<RequirementSummary> = {},
): RequirementSummary => ({
  id: requirementA,
  code: 'FLOW-R-1',
  projectId: projectA,
  title: '统一登录体验',
  priority: 'P1',
  status: 'confirmed',
  assignee: { id: memberA, displayName: '林沐' },
  iterationId: iterationA,
  hasCloseSnapshot: false,
  version: 0,
  createdBy: { id: memberA, displayName: '林沐' },
  createdAt: '2026-10-28T08:00:00Z',
  updatedAt: '2026-10-29T02:00:00Z',
  ...overrides,
});
export const requirementDetailFixture = (
  overrides: Partial<RequirementDetail> = {},
): RequirementDetail => ({
  ...requirementSummary(),
  descriptionMd: '统一登录体验的第一阶段目标。',
  acceptanceCriteriaMd: null,
  ...overrides,
});
export const memberOption = (userId: string, displayName: string) => ({
  id: '00000000-0000-4000-8000-000000000050',
  userId,
  displayName,
  role: 'member',
  status: 'active',
  joinedAt: '2026-09-02T00:00:00Z',
});
export const iterationOption = (overrides = {}) => ({
  id: iterationA,
  code: 'FLOW-I-1',
  name: '迭代一',
  status: 'active' as const,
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
export const commentFixture = (overrides = {}) => ({
  id: '00000000-0000-4000-8000-000000000060',
  projectId: projectA,
  documentType: 'requirement' as const,
  documentId: requirementA,
  author: { id: memberB, displayName: '陈汐' },
  bodyMd: '这条需求优先级需要再确认。',
  mentions: [],
  attachments: { mountIds: [] },
  version: 0,
  createdAt: '2026-10-29T01:00:00Z',
  updatedAt: '2026-10-29T01:00:00Z',
  ...overrides,
});
export const attachmentFixture = (overrides = {}) => ({
  id: '00000000-0000-4000-8000-000000000070',
  originalName: 'spec.md',
  mimeType: 'text/markdown',
  sizeBytes: 2048,
  uploaderId: memberA,
  status: 'active' as const,
  expiresAt: null,
  createdAt: '2026-10-29T01:00:00Z',
  contentPath: 'attachments/spec.md',
  stableReference: 'attachment://00000000-0000-4000-8000-000000000070',
  referenceId: '00000000-0000-4000-8000-000000000071',
  referenceType: 'mount' as const,
  ...overrides,
});
