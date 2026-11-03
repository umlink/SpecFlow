import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const priority = z.enum(['P0', 'P1', 'P2', 'P3']);
const user = z.object({ id: z.uuid(), displayName: z.string() });
export const executionResultSchema = z.object({
  runId: z.uuid(),
  status: z.enum(['not_run', 'running', 'passed', 'failed', 'blocked', 'skipped', 'interrupted']),
  contextHash: z.string(),
  current: z.boolean(),
});

export const testCaseSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  title: z.string(),
  priority,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  state: z.enum(['active', 'retired']),
  reviewedBasisId: z.uuid().nullable(),
  version: count,
  clarityRevision: count,
  testingRevision: count,
  humanResult: executionResultSchema.nullable().default(null),
  aiResult: executionResultSchema.nullable().default(null),
  openClarifications: count.default(0),
  resultDisagreement: z.boolean().default(false),
  createdBy: user,
  createdAt: instant,
  updatedAt: instant,
});
export const testCaseSchema = testCaseSummarySchema.extend({
  objectiveMd: z.string().nullable(),
  preconditionMd: z.string().nullable(),
  testDataMd: z.string().nullable(),
  steps: z.array(z.object({ stepId: z.string(), action: z.string(), expected: z.string() })),
  sourceRefs: z.array(
    z.object({
      kind: z.enum(['basis_point', 'document']),
      id: z.string(),
      ref: z.string().optional(),
    }),
  ),
  applicabilityMd: z.string().nullable(),
  updatedBy: user,
});
export const testCaseListSchema = z.object({
  items: z.array(testCaseSummarySchema),
  total: count,
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export const basisSchema = z.object({
  testingRevision: count,
  id: z.uuid().nullable(),
  seq: count.nullable(),
  basisHash: z.string().nullable(),
  origin: z.enum(['human', 'ai']).nullable(),
  createdAt: instant.nullable(),
  sourceRevisions: z.object({
    testingSourceRevision: count,
    sources: z.array(
      z.object({
        kind: z.enum(['requirement', 'document']),
        documentId: z.string().nullable().optional(),
        contentRevision: count.nullable().optional(),
      }),
    ),
  }),
  currentBasisHash: z.string(),
  contentChanged: z.boolean(),
  points: z
    .array(
      z.object({
        pointId: z.string(),
        kind: z.enum(['acceptance', 'scenario', 'constraint']),
        source: z.enum(['requirement', 'document']),
        quote: z.string(),
        documentId: z.string().nullable().optional(),
        location: z.string().nullable().optional(),
      }),
    )
    .nullable(),
  coverageIssues: z.array(
    z.object({
      pointId: z.string().nullable(),
      kind: z.enum(['unmapped_point', 'uncovered_point', 'unconfirmed_point', 'unassessed_source']),
      reason: z.string(),
    }),
  ),
});
export const mapSchema = z.object({
  requirementId: z.uuid(),
  basisId: z.uuid().nullable(),
  testingRevision: count,
  basisPoints: count,
  nodes: z.array(
    z.object({
      caseId: z.uuid(),
      title: z.string(),
      pointId: z.string().nullable(),
      humanStatus: z.string().nullable(),
      aiStatus: z.string().nullable(),
      openClarifications: count,
      unmapped: z.boolean(),
    }),
  ),
  unmappedCount: count,
  coverageGaps: z.array(z.object({ pointId: z.string(), quote: z.string() })),
  truncated: z.boolean(),
});
const runStatus = z.enum([
  'pending',
  'running',
  'finished',
  'cancelled',
  'interrupted',
  'invalidated',
]);
const runContext = z.object({
  environmentId: z.string(),
  environmentVersion: z.string().nullable().optional(),
  repoRef: z.string().nullable().optional(),
  commit: z.string().nullable().optional(),
  artifactHash: z.string().nullable().optional(),
  workspaceSummaryMd: z.string().nullable().optional(),
  notesMd: z.string().nullable().optional(),
});
export const runSummarySchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  basisId: z.uuid().nullable(),
  channel: z.enum(['human', 'ai']),
  origin: z.string(),
  ownerId: z.uuid(),
  status: runStatus,
  version: z.number().int().nonnegative(),
  context: runContext,
  itemCount: count,
  iterationId: z.uuid().nullable(),
  iterationName: z.string().nullable(),
  createdAt: instant,
  startedAt: instant.nullable(),
  finishedAt: instant.nullable(),
});
export const runListSchema = z.object({
  items: z.array(runSummarySchema),
  total: count.nullable(),
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
export const runDetailSchema = runSummarySchema.extend({
  validity: z.enum(['current', 'outdated', 'unknown']),
  resultCounts: z.record(z.string(), count),
  items: z.array(
    z.object({
      id: z.uuid(),
      caseId: z.uuid(),
      caseCode: z.string().nullable().optional(),
      caseTitle: z.string().nullable().optional(),
      steps: testCaseSchema.shape.steps,
      caseVersion: count,
      clarityRevision: count,
      status: z.string(),
      version: count,
      observedMd: z.string().nullable(),
      failedStepId: z.string().nullable(),
      evidence: z.object({ refs: z.array(z.string()), notesMd: z.string().nullish() }).nullish(),
      startedAt: instant.nullable(),
      finishedAt: instant.nullable(),
      outdated: z.boolean(),
    }),
  ),
});
export const caseDraftSchema = z.object({
  title: z.string().trim().min(1).max(200),
  objectiveMd: z.string().nullable().optional(),
  priority,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  preconditionMd: z.string().nullable().optional(),
  testDataMd: z.string().nullable().optional(),
  steps: z
    .array(
      z.object({
        stepId: z.string().optional(),
        action: z.string().trim().min(1).max(8000),
        expected: z.string().trim().min(4).max(8000),
      }),
    )
    .min(1)
    .max(30),
  sourceRefs: z
    .array(
      z.object({
        kind: z.enum(['basis_point', 'document']),
        id: z.string(),
        ref: z.string().optional(),
      }),
    )
    .optional(),
  applicabilityMd: z.string().nullable().optional(),
});
export const generationProposalSchema = z.object({
  proposalId: z.string(),
  operation: z.enum(['add', 'update', 'retire', 'reuse']),
  targetCaseId: z.uuid().nullable().optional(),
  expectedCaseVersion: count.nullable().optional(),
  sourceRefs: z
    .array(
      z.object({
        kind: z.enum(['basis_point', 'document']),
        id: z.string(),
        ref: z.string().optional(),
      }),
    )
    .default([]),
  reason: z.string(),
  caseDraft: caseDraftSchema.nullable().optional(),
});
export const generationSchema = z.object({
  requestId: z.uuid().nullable(),
  status: z.enum(['processing', 'success', 'up_to_date']),
  analysisComplete: z.boolean().nullable().optional(),
  basisPoints: z
    .array(
      z.object({
        pointId: z.string(),
        kind: z.enum(['acceptance', 'scenario', 'constraint']),
        source: z.enum(['requirement', 'document']),
        documentId: z.string().nullable().optional(),
        quote: z.string(),
        location: z.string().nullable().optional(),
      }),
    )
    .nullable()
    .optional(),
  sourceRefs: z
    .array(
      z.object({
        kind: z.enum(['basis_point', 'document']),
        id: z.string(),
        ref: z.string().optional(),
      }),
    )
    .nullable()
    .optional(),
  coverage: z
    .array(
      z.object({
        pointId: z.string().nullable(),
        caseIds: z.array(z.uuid()),
        status: z.enum(['covered', 'partial', 'uncovered', 'uncertain']),
        reason: z.string(),
      }),
    )
    .nullable()
    .optional(),
  questions: z.array(z.string()).nullable().optional(),
  proposals: z.array(generationProposalSchema).nullable().optional(),
});
export const generationOutputSchema = generationSchema.omit({ requestId: true, status: true });
export const generationRequestSchema = z.object({
  requestId: z.uuid(),
  status: z.string(),
  errorCode: z.string().nullable(),
  confirmedAt: instant.nullable(),
  output: generationOutputSchema.nullable().optional(),
});
export const clarificationSchema = z.object({
  id: z.uuid(),
  caseId: z.uuid(),
  caseVersion: count,
  stepId: z.string().nullable(),
  issueType: z.enum([
    'ambiguous_step',
    'missing_precondition',
    'unclear_expectation',
    'environment_unclear',
    'other',
  ]),
  questionMd: z.string(),
  observationMd: z.string().nullable(),
  expectedMd: z.string().nullable(),
  sourceChannel: z.enum(['human', 'ai']),
  actorId: z.uuid(),
  state: z.enum(['open', 'resolved']),
  version: count,
  resolution: z.string().nullable(),
  resolutionReasonMd: z.string().nullable(),
  resolvedBy: z.uuid().nullable(),
  resolvedAt: instant.nullable(),
  createdAt: instant,
  updatedAt: instant,
});
export const clarificationListSchema = z.object({
  items: z.array(clarificationSchema),
  total: count,
});
export type TestCaseSummary = z.infer<typeof testCaseSummarySchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type TestCaseList = z.infer<typeof testCaseListSchema>;
export type TestCaseMap = z.infer<typeof mapSchema>;
export type RunSummary = z.infer<typeof runSummarySchema>;
export type RunDetail = z.infer<typeof runDetailSchema>;
export type BasisPoint = {
  pointId: string;
  kind: 'acceptance' | 'scenario' | 'constraint';
  source: 'requirement' | 'document';
  quote: string;
  documentId?: string | null;
  location?: string | null;
};
export type CoverageIssue = {
  pointId: string | null;
  kind: 'unmapped_point' | 'uncovered_point' | 'unconfirmed_point' | 'unassessed_source';
  reason: string;
};
export type Generation = z.infer<typeof generationSchema>;
export type GenerationProposal = z.infer<typeof generationProposalSchema>;
export type Clarification = z.infer<typeof clarificationSchema>;
export type TestCaseListQuery = NonNullable<
  NonNullable<operations['listTestCases']['parameters']>['query']
>;
