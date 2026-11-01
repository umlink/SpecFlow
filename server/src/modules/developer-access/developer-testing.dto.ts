import { z } from 'zod';
import { markdownSchema } from '../work-items/work-item.dto.js';
import { runContext, itemResultHuman } from '../testing/dto/testing-runs.dto.js';

export type CreateMyTestRunInput = z.infer<typeof createMyTestRunInput>;
export type ClaimMyTestRunInput = z.infer<typeof claimMyTestRunInput>;
export type ReportMyTestResultInput = z.infer<typeof reportMyTestResultInput>;
export type FinishMyTestRunInput = z.infer<typeof finishMyTestRunInput>;
export type CancelMyTestRunInput = z.infer<typeof cancelMyTestRunInput>;
export type MarkMyTestCaseUnclearInput = z.infer<typeof markMyTestCaseUnclearInput>;

export const listTestCasesInput = z.strictObject({
  projectId: z.uuid(),
  requirementId: z.uuid().optional(),
  state: z.enum(['active', 'retired']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(2048).optional(),
});

export const getTestCaseInput = z.strictObject({
  projectId: z.uuid(),
  caseId: z.uuid(),
});

export const getTestRunInput = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
});

export const createMyTestRunInput = z.strictObject({
  projectId: z.uuid(),
  requirementId: z.uuid(),
  basisId: z.uuid(),
  channel: z.literal('ai'),
  caseIds: z.array(z.uuid()).min(1).max(100),
  caseVersions: z.record(z.uuid(), z.number().int().nonnegative()),
  context: runContext,
  idempotencyKey: z.string().min(1).max(64),
});

export const claimMyTestRunInput = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
  version: z.number().int().nonnegative(),
  claimId: z.uuid(),
  idempotencyKey: z.string().min(1).max(64),
});

export const heartbeatMyTestRunInput = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
  claimId: z.uuid(),
});

export const reportMyTestResultInput = itemResultHuman.and(
  z.strictObject({
    projectId: z.uuid(),
    runId: z.uuid(),
    itemId: z.uuid(),
    claimId: z.uuid(),
    idempotencyKey: z.string().min(1).max(64),
  }),
);

export const finishMyTestRunInput = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
  version: z.number().int().nonnegative(),
  claimId: z.uuid(),
  remaining: z.array(
    z.strictObject({
      caseId: z.uuid(),
      status: z.enum(['blocked', 'skipped']),
      observedMd: markdownSchema,
    }),
  ),
  idempotencyKey: z.string().min(1).max(64),
});

export const cancelMyTestRunInput = z.strictObject({
  projectId: z.uuid(),
  runId: z.uuid(),
  version: z.number().int().nonnegative(),
  idempotencyKey: z.string().min(1).max(64),
});

export const markMyTestCaseUnclearInput = z.strictObject({
  projectId: z.uuid(),
  caseId: z.uuid(),
  caseVersion: z.number().int().nonnegative(),
  stepId: z.string().max(64).nullish(),
  issueType: z.enum([
    'ambiguous_step',
    'missing_precondition',
    'unclear_expectation',
    'environment_unclear',
    'other',
  ]),
  questionMd: markdownSchema,
  observationMd: markdownSchema.nullish(),
  expectedMd: markdownSchema.nullish(),
  runId: z.uuid(),
  runItemId: z.uuid(),
  claimId: z.uuid(),
  idempotencyKey: z.string().min(1).max(64),
});
