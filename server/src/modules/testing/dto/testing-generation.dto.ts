import { z } from 'zod';
import { markdownSchema, prioritySchema } from '../../work-items/work-item.dto.js';
import { caseSourceRefs, testCaseStep, testMethod } from './testing.dto.js';

export const changeNotice = z.strictObject({
  revision: z.number().int().nonnegative(),
  changes: z.array(
    z.strictObject({
      sourceKind: z.enum(['requirement', 'prd', 'prototype']),
      sourceName: z.string().nullable(),
      action: z.enum(['update', 'add', 'replace', 'delete']),
      changedFields: z.array(z.string()),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export const aiContextResponse = z.strictObject({
  hasCases: z.boolean(),
  hasBusinessModules: z.boolean(),
  latestChangeRevision: z.number().int().nonnegative(),
  changeNotice: changeNotice.nullable(),
  capabilities: z.strictObject({
    initial: z.boolean(),
    impactAnalysis: z.boolean(),
    incremental: z.boolean(),
  }),
});
export const contentChangeRead = z.strictObject({ revision: z.number().int().nonnegative() });
export const contentChangeReadResponse = z.strictObject({
  latestChangeRevision: z.number().int().nonnegative(),
  changeNotice: changeNotice.nullable(),
});

export const initialGenerationStart = z.strictObject({ mode: z.literal('initial') });
export const incrementalGenerationStart = z.strictObject({
  mode: z.literal('incremental'),
  analysisRequestId: z.uuid(),
});
export const generationStart = z.discriminatedUnion('mode', [
  initialGenerationStart,
  incrementalGenerationStart,
]);

export const caseDraft = z.strictObject({
  businessModuleId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  priority: prioritySchema.default('P2'),
  method: testMethod,
  preconditionMd: markdownSchema.nullish(),
  steps: z.array(testCaseStep).min(1).max(30),
  sourceRefs: caseSourceRefs.default([]),
  applicabilityMd: markdownSchema.nullish(),
});

/** The stored case may predate required business modules and therefore be unclassified. */
export const beforeCase = caseDraft.extend({ businessModuleId: z.uuid().nullable() });

export const sourceReference = z.strictObject({
  kind: z.enum(['requirement', 'prd', 'prototype']),
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(240),
  location: z.string().max(240).nullish(),
});

export const impactAnalysisOutput = z.strictObject({
  summary: z.string().min(1).max(4000),
  changedSources: z.array(sourceReference).max(100),
  moduleImpacts: z
    .array(
      z.strictObject({
        businessModuleId: z.uuid(),
        reason: z.string().min(1).max(2000),
        sourceRefs: z.array(sourceReference).max(20),
      }),
    )
    .max(100),
  caseIssues: z
    .array(
      z.strictObject({
        targetCaseId: z.uuid(),
        suggestedOperation: z.enum(['update', 'retire']),
        reason: z.string().min(1).max(2000),
        sourceRefs: z.array(sourceReference).max(20),
      }),
    )
    .max(100),
  questions: z.array(z.string().min(1).max(2000)).max(30),
});

export const generationProposal = z.strictObject({
  proposalId: z.string().min(1).max(64),
  operation: z.enum(['add', 'update', 'retire']),
  businessModuleId: z.uuid().nullable().default(null),
  targetCaseId: z.uuid().nullish(),
  targetCaseTitle: z.string().max(200).nullish(),
  reason: z.string().min(1).max(2000),
  sourceRefs: z.array(sourceReference).max(20).default([]),
  beforeCase: beforeCase.nullish(),
  caseDraft: caseDraft.nullish(),
});

export const generationOutput = z.strictObject({
  proposals: z
    .array(generationProposal)
    .max(30)
    .superRefine((proposals, ctx) => {
      const proposalIds = new Set<string>();
      const targets = new Set<string>();
      for (const proposal of proposals) {
        if (proposalIds.has(proposal.proposalId))
          ctx.addIssue({ code: 'custom', message: 'Duplicate proposalId.' });
        proposalIds.add(proposal.proposalId);
        const requiresDraft = proposal.operation === 'add' || proposal.operation === 'update';
        if (requiresDraft && !proposal.businessModuleId)
          ctx.addIssue({ code: 'custom', message: 'Business module required for add or update.' });
        if (proposal.operation === 'retire' && proposal.caseDraft)
          ctx.addIssue({ code: 'custom', message: 'Retire cannot carry an editable draft.' });
        if (requiresDraft && !proposal.caseDraft)
          ctx.addIssue({ code: 'custom', message: 'Draft required for add or update.' });
        if (proposal.operation === 'add' && proposal.targetCaseId)
          ctx.addIssue({ code: 'custom', message: 'Add cannot target an existing case.' });
        if (proposal.operation !== 'add' && !proposal.targetCaseId)
          ctx.addIssue({ code: 'custom', message: 'Target required for update or retire.' });
        if (proposal.targetCaseId) {
          if (targets.has(proposal.targetCaseId))
            ctx.addIssue({ code: 'custom', message: 'Duplicate proposal target.' });
          targets.add(proposal.targetCaseId);
        }
      }
    }),
});

export const generationStartResponse = z.strictObject({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success']),
  output: generationOutput.nullish(),
});
export const impactAnalysisResponse = z.strictObject({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success']),
  output: impactAnalysisOutput.nullish(),
});
export const generationRequestResponse = z.strictObject({
  requestId: z.uuid(),
  phase: z.enum(['initial', 'impact_analysis', 'incremental']),
  status: z.string(),
  errorCode: z.string().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  sourceWarnings: z.array(z.string()),
  analysis: impactAnalysisOutput.nullish(),
  output: generationOutput.nullish(),
});
export const generationSelection = z.strictObject({
  proposalId: z.string().min(1).max(64),
  caseDraft: caseDraft.nullish(),
});
export const generationConfirm = z.strictObject({
  selections: z.array(generationSelection).min(1).max(30),
});
export const generationConfirmResponse = z.strictObject({
  requestId: z.uuid(),
  addedCaseIds: z.array(z.uuid()),
  updatedCaseIds: z.array(z.uuid()),
  retiredCaseIds: z.array(z.uuid()),
});
