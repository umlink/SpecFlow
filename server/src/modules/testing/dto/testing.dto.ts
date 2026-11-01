import { z } from 'zod';
import { commonErrorCodes } from '../../../common/errors/error-codes.js';
import { BusinessError } from '../../../common/errors/business-error.js';
import { prioritySchema, markdownSchema, pageQuery } from '../../work-items/work-item.dto.js';
import { newId } from '../../../common/utils/id.js';
import { itemStatus, runChannel } from './testing-runs.dto.js';

// Stable per-step identifier: server-issued on create, client-preserved on edit.
export const stepIdSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

/** Every step must carry a decidable expectation; bare "ok"/"符合要求" is rejected. */
export const testCaseStep = z.strictObject({
  stepId: stepIdSchema.optional(),
  action: z.string().trim().min(1).max(8000),
  expected: z.string().trim().min(4).max(8000),
});

export type TestCaseStepInput = z.infer<typeof testCaseStep>;

/** Server-side normalization: issue stable stepIds and enforce the 16KiB limit.
 * Kept out of the Zod schema so the contract stays JSON-Schema representable. */
export function normalizeTestCaseSteps(steps: TestCaseStepInput[]) {
  const withIds = steps.map((step) => ({
    stepId: step.stepId ?? newId(),
    action: step.action,
    expected: step.expected,
  }));
  const ids = new Set<string>();
  for (const step of withIds) {
    if (ids.has(step.stepId)) {
      throw new BusinessError(400, commonErrorCodes.FIELD_VALIDATION, 'Duplicate stepId.');
    }
    ids.add(step.stepId);
  }
  const json = JSON.stringify(withIds);
  if (Buffer.byteLength(json, 'utf8') > 16 * 1024) {
    throw new BusinessError(400, 'TEST_CASE_TOO_LARGE');
  }
  return withIds;
}

export const testMethod = z.enum(['api', 'browser', 'script', 'manual']);
export const testCaseState = z.enum(['active', 'retired']);
const basisSourceKind = z.enum(['requirement', 'document']);

/** Source reference into the confirmed basis: basis-point ids or selected document ids. */
export const caseSourceRefs = z
  .array(
    z.strictObject({
      kind: z.enum(['basis_point', 'document']),
      id: z.string().min(1).max(128),
      ref: z.string().max(200).optional(),
    }),
  )
  .max(20);

const stepsLimit = 30;

export const testCaseCreate = z.strictObject({
  title: z.string().trim().min(1).max(200),
  objectiveMd: markdownSchema.nullish(),
  priority: prioritySchema.default('P2'),
  method: testMethod,
  preconditionMd: markdownSchema.nullish(),
  testDataMd: markdownSchema.nullish(),
  steps: z.array(testCaseStep).min(1).max(stepsLimit),
  sourceRefs: caseSourceRefs.default([]),
  applicabilityMd: markdownSchema.nullish(),
  /** Current baseline the case is written against; null only before first confirmation. */
  reviewedBasisId: z.uuid().nullable().default(null),
});

export const testCasePatch = z.strictObject({
  version: z.number().int().nonnegative(),
  testingRevision: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(200).optional(),
  objectiveMd: markdownSchema.nullish(),
  priority: prioritySchema.optional(),
  method: testMethod.optional(),
  preconditionMd: markdownSchema.nullish(),
  testDataMd: markdownSchema.nullish(),
  steps: z.array(testCaseStep).min(1).max(stepsLimit).optional(),
  sourceRefs: caseSourceRefs.optional(),
  applicabilityMd: markdownSchema.nullish(),
});

export const testCaseAction = z.strictObject({
  version: z.number().int().nonnegative(),
  testingRevision: z.number().int().nonnegative(),
});

export const caseExecutionResult = z.strictObject({
  runId: z.uuid(),
  status: itemStatus,
  contextHash: z.string(),
  current: z.boolean(),
});

export const testCaseQuery = z
  .strictObject({
    ...pageQuery,
    requirementId: z.uuid().optional(),
    state: testCaseState.optional(),
    method: testMethod.optional(),
    priority: prioritySchema.optional(),
    code: z.string().max(32).optional(),
    humanStatus: itemStatus.optional(),
    aiStatus: itemStatus.optional(),
    resultDisagreement: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    hasOpenClarification: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0 || true, 'Query required');

export const testCaseSummary = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  title: z.string(),
  priority: prioritySchema,
  method: testMethod,
  state: testCaseState,
  reviewedBasisId: z.uuid().nullable(),
  version: z.number().int().nonnegative(),
  clarityRevision: z.number().int().nonnegative(),
  testingRevision: z.number().int().nonnegative(),
  humanResult: caseExecutionResult.nullable().default(null),
  aiResult: caseExecutionResult.nullable().default(null),
  openClarifications: z.number().int().nonnegative().default(0),
  resultDisagreement: z.boolean().default(false),
  createdBy: z.strictObject({ id: z.uuid(), displayName: z.string() }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const testCaseResponse = testCaseSummary.extend({
  objectiveMd: z.string().nullable(),
  preconditionMd: z.string().nullable(),
  testDataMd: z.string().nullable(),
  steps: z.array(z.strictObject({ stepId: z.string(), action: z.string(), expected: z.string() })),
  sourceRefs: caseSourceRefs,
  applicabilityMd: z.string().nullable(),
  updatedBy: z.strictObject({ id: z.uuid(), displayName: z.string() }),
});

export const testCaseList = z.strictObject({
  items: z.array(testCaseSummary),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

// --- Basis ---

/** One acceptance basis point captured inside a snapshot. */
export const basisPoint = z.strictObject({
  pointId: z.string().min(1).max(64),
  kind: z.enum(['acceptance', 'scenario', 'constraint']),
  source: basisSourceKind,
  documentId: z.string().max(128).nullish(),
  quote: z.string().max(2000),
  location: z.string().max(200).nullish(),
});

export const coverageIssue = z.strictObject({
  pointId: z.string().max(64).nullable(),
  kind: z.enum(['unmapped_point', 'uncovered_point', 'unconfirmed_point', 'unassessed_source']),
  reason: z.string().max(2000),
});

export const basisSources = z
  .array(
    z.strictObject({
      kind: basisSourceKind,
      documentId: z.string().max(128).nullish(),
      contentRevision: z.number().int().nonnegative().nullish(),
    }),
  )
  .min(1)
  .max(10);

export const testBasisResponse = z.strictObject({
  testingRevision: z.number().int().nonnegative(),
  id: z.uuid().nullable(),
  seq: z.number().int().nonnegative().nullable(),
  basisHash: z.string().length(64).nullable(),
  origin: runChannel.nullable(),
  createdAt: z.iso.datetime().nullable(),
  sourceRevisions: z.strictObject({
    testingSourceRevision: z.number().int().nonnegative(),
    sources: z.array(
      z.strictObject({
        kind: basisSourceKind,
        documentId: z.string().max(128).nullish(),
        contentRevision: z.number().int().nonnegative().nullish(),
      }),
    ),
  }),
  /** null means the current content was never captured: first analysis is explicit. */
  currentBasisHash: z.string().length(64),
  contentChanged: z.boolean(),
  points: z.array(basisPoint).max(200).nullable(),
  coverageIssues: z.array(coverageIssue),
});

export const testBasisConfirmation = z.strictObject({
  testingRevision: z.number().int().nonnegative().optional(),
  expectedBasisId: z.uuid().nullable().optional(),
  points: z.array(basisPoint).max(200),
  sources: basisSources,
  coverageIssues: z.array(coverageIssue).default([]),
  resolvedCoverageIssues: z
    .array(coverageIssue.extend({ reason: z.string().trim().min(1).max(2000) }))
    .max(200)
    .default([]),
  requestId: z.uuid().nullish(),
});

// --- Mindmap summary (bounded) ---

export const testCaseMapQuery = z.strictObject({
  requirementId: z.uuid(),
  limit: z.coerce.number().int().min(1).max(300).default(300),
});

export const testCaseMapResponse = z.strictObject({
  requirementId: z.uuid(),
  basisId: z.uuid().nullable(),
  testingRevision: z.number().int().nonnegative(),
  basisPoints: z.number().int().nonnegative(),
  nodes: z.array(
    z.strictObject({
      caseId: z.uuid(),
      title: z.string(),
      pointId: z.string().max(64).nullable(),
      humanStatus: z.string().nullable(),
      aiStatus: z.string().nullable(),
      openClarifications: z.number().int().nonnegative(),
      unmapped: z.boolean(),
    }),
  ),
  unmappedCount: z.number().int().nonnegative(),
  coverageGaps: z.array(z.strictObject({ pointId: z.string(), quote: z.string() })),
  truncated: z.boolean(),
});
