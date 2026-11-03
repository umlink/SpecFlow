import { z } from 'zod';
import { markdownSchema } from '../../work-items/work-item.dto.js';

export const runChannel = z.enum(['human', 'ai']);
export const deferredItemStatus = z.enum(['blocked', 'skipped']);
export const runStatus = z.enum([
  'pending',
  'running',
  'finished',
  'cancelled',
  'interrupted',
  'invalidated',
]);
export const runValidity = z.enum(['current', 'outdated', 'unknown']);
export const itemStatus = z.enum([
  'not_run',
  'running',
  'passed',
  'failed',
  'blocked',
  'skipped',
  'interrupted',
]);

/** Execution context self-reported by the client; credentials never pass here. */
export const runContext = z.strictObject({
  environmentId: z.string().min(1).max(120),
  environmentVersion: z.string().max(120).nullish(),
  repoRef: z.string().max(200).nullish(),
  commit: z.string().max(64).nullish(),
  artifactHash: z.string().max(128).nullish(),
  workspaceSummaryMd: markdownSchema.nullish(),
  notesMd: markdownSchema.nullish(),
});

export const runCreate = z.strictObject({
  requirementId: z.uuid(),
  basisId: z.uuid(),
  channel: runChannel,
  caseIds: z.array(z.uuid()).min(1).max(100),
  /** Frozen expected versions per case; mismatch rejects the whole run. */
  caseVersions: z.record(z.uuid(), z.number().int().nonnegative()),
  context: runContext,
});

export const runSummary = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  basisId: z.uuid().nullable(),
  channel: runChannel,
  origin: z.string(),
  ownerId: z.uuid(),
  status: runStatus,
  version: z.number().int().nonnegative(),
  context: runContext,
  itemCount: z.number().int().nonnegative(),
  iterationId: z.uuid().nullable(),
  iterationName: z.string().nullable(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
});

export const runItemResponse = z.strictObject({
  id: z.uuid(),
  caseId: z.uuid(),
  caseCode: z.string().nullish(),
  caseTitle: z.string().nullish(),
  /** Steps frozen when the run was created, including stable failure identifiers. */
  steps: z.array(z.strictObject({ stepId: z.string(), action: z.string(), expected: z.string() })),
  caseVersion: z.number().int().nonnegative(),
  clarityRevision: z.number().int().nonnegative(),
  status: itemStatus,
  version: z.number().int().nonnegative(),
  observedMd: z.string().nullable(),
  failedStepId: z.string().nullable(),
  evidence: z
    .strictObject({
      refs: z.array(z.string().max(500)).max(10),
      notesMd: markdownSchema.nullish(),
    })
    .nullish(),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  outdated: z.boolean(),
});

export const runDetail = runSummary.extend({
  items: z.array(runItemResponse),
  validity: runValidity,
  resultCounts: z.record(z.string(), z.number().int().nonnegative()),
});

export const runList = z.strictObject({
  items: z.array(runSummary),
  total: z.number().int().nonnegative().nullable(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

export const runQuery = z
  .strictObject({
    ...{
      limit: z.coerce.number().int().min(1).max(100).default(20),
      cursor: z.string().max(2048).optional(),
    },
    requirementId: z.uuid().optional(),
    channel: runChannel.optional(),
    status: runStatus.optional(),
    ownerId: z.uuid().optional(),
    iterationId: z.uuid().optional(),
    contextHash: z.string().length(64).optional(),
    validity: runValidity.optional(),
  })
  .refine((value) => !(value.validity === 'outdated' && value.status), 'Conflicting filters');

export const runStart = z.strictObject({ version: z.number().int().nonnegative() });
export const runFinish = z.strictObject({ version: z.number().int().nonnegative() });
export const runCancel = z.strictObject({ version: z.number().int().nonnegative() });

export const runClaim = z.strictObject({
  version: z.number().int().nonnegative(),
  claimId: z.uuid(),
});

/** Evidence is bounded text plus at most 10 https/repo-relative references. */
export const evidenceSchema = z
  .strictObject({
    refs: z.array(z.string().max(500)).max(10).default([]),
    notesMd: markdownSchema.nullish(),
  })
  .refine(
    (value) =>
      value.refs.every(
        (ref) => ref.startsWith('https://') || (!ref.includes('://') && !ref.startsWith('//')),
      ),
    'Evidence references must be https or repository-relative paths.',
  );

export const itemResultHuman = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('passed'),
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    evidence: evidenceSchema.optional(),
  }),
  z.strictObject({
    status: z.literal('failed'),
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    failedStepId: z.string().max(64),
    evidence: evidenceSchema.optional(),
  }),
  z.strictObject({
    status: deferredItemStatus,
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    evidence: evidenceSchema.optional(),
  }),
]);

export const itemResultAi = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('passed'),
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    evidence: evidenceSchema.optional(),
  }),
  z.strictObject({
    status: z.literal('failed'),
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    failedStepId: z.string().max(64),
    evidence: evidenceSchema.optional(),
  }),
  z.strictObject({
    status: deferredItemStatus,
    version: z.number().int().nonnegative(),
    observedMd: markdownSchema,
    evidence: evidenceSchema.optional(),
  }),
]);

export const runFinishAi = z.strictObject({
  version: z.number().int().nonnegative(),
  /** Remaining non-terminal items are reported as blocked or skipped, never passed. */
  remaining: z.array(
    z.strictObject({
      caseId: z.uuid(),
      status: deferredItemStatus,
      observedMd: markdownSchema,
    }),
  ),
});

// --- Clarifications ---

export const clarificationIssueType = z.enum([
  'ambiguous_step',
  'missing_precondition',
  'unclear_expectation',
  'environment_unclear',
  'other',
]);

export const clarificationCreate = z.strictObject({
  caseVersion: z.number().int().nonnegative(),
  stepId: z.string().max(64).nullish(),
  issueType: clarificationIssueType,
  questionMd: markdownSchema,
  observationMd: markdownSchema.nullish(),
  expectedMd: markdownSchema.nullish(),
  runId: z.uuid().nullish(),
  runItemId: z.uuid().nullish(),
  claimId: z.uuid().nullish(),
});

export const clarificationResponse = z.strictObject({
  id: z.uuid(),
  caseId: z.uuid(),
  caseVersion: z.number().int().nonnegative(),
  stepId: z.string().nullable(),
  issueType: clarificationIssueType,
  questionMd: z.string(),
  observationMd: z.string().nullable(),
  expectedMd: z.string().nullable(),
  sourceChannel: runChannel,
  actorId: z.uuid(),
  state: z.enum(['open', 'resolved']),
  version: z.number().int().nonnegative(),
  resolution: z.string().nullable(),
  resolutionReasonMd: z.string().nullable(),
  resolvedBy: z.uuid().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const clarificationList = z.strictObject({
  items: z.array(clarificationResponse),
  total: z.number().int().nonnegative(),
});

export const clarificationResolve = z.strictObject({
  caseVersion: z.number().int().nonnegative(),
  issueVersion: z.number().int().nonnegative(),
  clarityRevision: z.number().int().nonnegative(),
  resolution: z.enum(['case_updated', 'no_change_needed', 'not_a_defect', 'duplicate', 'wont_fix']),
  resolutionReasonMd: markdownSchema,
  /** Explicit re-test requirement: old passes never auto-revive. */
  requireRetest: z.boolean().default(true),
});
