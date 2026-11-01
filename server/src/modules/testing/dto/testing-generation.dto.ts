import { z } from 'zod';
import { markdownSchema } from '../../work-items/work-item.dto.js';
import {
  testCaseStep,
  testMethod,
  caseSourceRefs,
  coverageIssue,
  basisPoint,
} from './testing.dto.js';
import { prioritySchema } from '../../work-items/work-item.dto.js';

export const generationStart = z.strictObject({
  sourceVersion: z.number().int().nonnegative(),
  testingRevision: z.number().int().nonnegative(),
  /** Confirmed baseline the comparison runs against; null = first analysis. */
  expectedBasisId: z.uuid().nullable(),
  /** Explicit regeneration even when the hash says nothing changed. */
  force: z.boolean().default(false),
});

export const caseDraft = z.strictObject({
  title: z.string().trim().min(1).max(200),
  objectiveMd: markdownSchema.nullish(),
  priority: prioritySchema.default('P2'),
  method: testMethod,
  preconditionMd: markdownSchema.nullish(),
  testDataMd: markdownSchema.nullish(),
  steps: z.array(testCaseStep).min(1).max(30),
  sourceRefs: caseSourceRefs.default([]),
  applicabilityMd: markdownSchema.nullish(),
});

export const generationCoverage = z.strictObject({
  pointId: z.string().max(64).nullable(),
  caseIds: z.array(z.uuid()).max(50),
  status: z.enum(['covered', 'partial', 'uncovered', 'uncertain']),
  reason: z.string().max(2000),
});

export const generationProposal = z.strictObject({
  proposalId: z.string().min(1).max(64),
  operation: z.enum(['add', 'update', 'retire', 'reuse']),
  targetCaseId: z.uuid().nullish(),
  expectedCaseVersion: z.number().int().nonnegative().nullish(),
  sourceRefs: caseSourceRefs.default([]),
  reason: z.string().max(2000),
  caseDraft: caseDraft.nullish(),
});

/** Model output contract; service-side validation rejects unknown references. */
export const generationOutput = z.strictObject({
  analysisComplete: z.boolean(),
  /** First analysis may establish structured basis points before a baseline exists. */
  basisPoints: z.array(basisPoint).max(200).default([]),
  sourceRefs: caseSourceRefs.default([]),
  coverage: z.array(generationCoverage).max(200),
  questions: z.array(z.string().max(2000)).max(30),
  proposals: z
    .array(generationProposal)
    .max(30)
    .refine((proposals) => {
      const ids = new Set<string>();
      return proposals.every((p) => !ids.has(p.proposalId) && ids.add(p.proposalId));
    }, 'Duplicate proposalId')
    .refine(
      (proposals) =>
        proposals.every((p) =>
          p.operation === 'add' || p.operation === 'reuse'
            ? true
            : Boolean(p.targetCaseId) &&
              p.expectedCaseVersion !== undefined &&
              p.expectedCaseVersion !== null,
        ),
      'targetCaseId and expectedCaseVersion are required for update/retire',
    )
    .refine((proposals) => {
      const targets = new Set<string>();
      return proposals.every((p) => {
        if (!p.targetCaseId) return true;
        if (targets.has(p.targetCaseId)) return false;
        targets.add(p.targetCaseId);
        return true;
      });
    }, 'Duplicate target case'),
});

export const generationStartResponse = z.strictObject({
  requestId: z.uuid().nullable(),
  status: z.enum(['processing', 'success', 'up_to_date']),
  analysisComplete: z.boolean().nullish(),
  basisPoints: z.array(basisPoint).nullish(),
  sourceRefs: caseSourceRefs.nullish(),
  coverage: z.array(generationCoverage).nullish(),
  questions: z.array(z.string()).nullish(),
  proposals: z.array(generationProposal).nullish(),
});

export const generationRequestResponse = z.strictObject({
  requestId: z.uuid(),
  status: z.string(),
  errorCode: z.string().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  output: generationOutput.nullish(),
});

export const generationSelection = z.strictObject({
  proposalId: z.string().min(1).max(64),
  /** Edited draft overrides the model draft; defaults to the original. */
  caseDraft: caseDraft.nullish(),
});

export const generationConfirm = z.strictObject({
  requestId: z.uuid(),
  selections: z.array(generationSelection).max(30),
  expectedBasisId: z.uuid().nullable(),
  testingRevision: z.number().int().nonnegative(),
  /** Explicit per-point mapping when human review decides coverage. */
  resolvedCoverageIssues: z
    .array(coverageIssue.extend({ reason: z.string().trim().min(1).max(2000) }))
    .max(200)
    .default([]),
  points: z.array(basisPoint).max(200).default([]),
});

export const generationConfirmResponse = z.strictObject({
  requestId: z.uuid(),
  basisId: z.uuid(),
  testingRevision: z.number().int().nonnegative(),
  addedCaseIds: z.array(z.uuid()),
  updatedCaseIds: z.array(z.uuid()),
  retiredCaseIds: z.array(z.uuid()),
  reusedCaseIds: z.array(z.uuid()),
});
