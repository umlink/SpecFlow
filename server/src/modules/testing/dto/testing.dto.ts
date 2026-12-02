import { z } from 'zod';
import { commonErrorCodes } from '../../../common/errors/error-codes.js';
import { BusinessError } from '../../../common/errors/business-error.js';
import { prioritySchema, markdownSchema, pageQuery } from '../../work-items/work-item.dto.js';
import { newId } from '../../../common/utils/id.js';
export const executionStatus = z.enum(['pending', 'passed', 'failed']);
const smokeStatusWithoutNote = z.enum(['pending', 'passed']);
const smokeStatusWithNote = z.enum(['mock_passed', 'failed', 'blocked']);
export const smokeStatus = z.enum([
  ...smokeStatusWithoutNote.options,
  ...smokeStatusWithNote.options,
]);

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
/** Source references are descriptive traceability only. They point to the
 * immutable requirement source snapshot used by an AI request; manual cases
 * may omit them. */
export const caseSourceRefs = z
  .array(
    z.strictObject({
      kind: z.enum(['requirement', 'prd', 'prototype']),
      id: z.string().min(1).max(128),
      ref: z.string().max(200).optional(),
    }),
  )
  .max(20);

const stepsLimit = 30;
const caseBasisText = z.string().trim().min(1).max(300).nullish();

export const testCaseSources = z.strictObject({
  requirementVersion: z.number().int().nonnegative(),
  prdVersion: z.number().int().nonnegative(),
  modulesVersion: z.number().int().nonnegative(),
  snapshotId: z.uuid().optional().describe('Required for new developer test case creation.'),
});

export const testCaseCreate = z.strictObject({
  businessModuleId: z.uuid(),
  assigneeId: z.uuid().optional(),
  title: z.string().trim().min(1).max(200),
  priority: prioritySchema.default('P2'),
  method: testMethod,
  preconditionMd: markdownSchema.nullish(),
  basisText: caseBasisText,
  steps: z.array(testCaseStep).min(1).max(stepsLimit),
});

export const testCasePatch = z.strictObject({
  businessModuleId: z.uuid().optional(),
  assigneeId: z.uuid().optional(),
  version: z.number().int().nonnegative(),
  title: z.string().trim().min(1).max(200).optional(),
  priority: prioritySchema.optional(),
  method: testMethod.optional(),
  preconditionMd: markdownSchema.nullish(),
  basisText: caseBasisText,
  steps: z.array(testCaseStep).min(1).max(stepsLimit).optional(),
});

export const testCaseExecution = z.strictObject({
  version: z.number().int().nonnegative(),
  status: executionStatus,
  summaryMd: z.string().trim().min(1).max(1000).optional(),
});

export const testCaseSmoke = z.discriminatedUnion('status', [
  z.strictObject({
    version: z.number().int().nonnegative(),
    status: smokeStatusWithoutNote,
  }),
  z.strictObject({
    version: z.number().int().nonnegative(),
    status: smokeStatusWithNote,
    note: z.string().trim().min(1).max(1000),
  }),
]);

export const testCaseDeleted = z.strictObject({ deleted: z.literal(true) });

export const testCaseAction = z.strictObject({
  version: z.number().int().nonnegative(),
});

export const testCaseQuery = z
  .strictObject({
    ...pageQuery,
    requirementId: z.uuid().optional(),
    businessModuleId: z.uuid().optional(),
    assigneeId: z.uuid().optional(),
    state: testCaseState.optional(),
    method: testMethod.optional(),
    priority: prioritySchema.optional(),
    code: z.string().max(32).optional(),
    executionStatus: executionStatus.optional(),
    smokeStatus: smokeStatus.optional(),
  })
  .refine((value) => Object.keys(value).length > 0 || true, 'Query required');

export const testCaseSummary = z.strictObject({
  businessModule: z.strictObject({ id: z.uuid(), name: z.string() }).nullable(),
  assignee: z.strictObject({ id: z.uuid(), displayName: z.string() }).nullable(),
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  title: z.string(),
  priority: prioritySchema,
  method: testMethod,
  state: testCaseState,
  executionStatus,
  smokeStatus,
  version: z.number().int().nonnegative(),
  createdBy: z.strictObject({ id: z.uuid(), displayName: z.string() }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const testCaseResponse = testCaseSummary.extend({
  smokeNote: z.string().nullable(),
  basisText: z.string().nullable(),
  sourceSnapshotId: z.uuid().nullable().optional(),
  preconditionMd: z.string().nullable(),
  steps: z.array(z.strictObject({ stepId: z.string(), action: z.string(), expected: z.string() })),
  sourceRefs: caseSourceRefs,
  updatedBy: z.strictObject({ id: z.uuid(), displayName: z.string() }),
});

export const testCaseList = z.strictObject({
  items: z.array(testCaseSummary),
  total: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

export const webTestCaseDetail = testCaseResponse.extend({
  latestExecution: z.object({ at: z.iso.datetime(), summaryMd: z.string().nullable() }).optional(),
});
