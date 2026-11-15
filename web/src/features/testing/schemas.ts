import { prioritySchema as priority } from '@/lib/work-item-definitions';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();

const user = z.object({ id: z.uuid(), displayName: z.string() });
export const testCaseExecutionStatusSchema = z.enum(['pending', 'passed', 'failed']);

export const testCaseSummarySchema = z.object({
  businessModule: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  assignee: user.nullable(),
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  requirementId: z.uuid(),
  title: z.string(),
  priority,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  state: z.enum(['active', 'retired']),
  executionStatus: testCaseExecutionStatusSchema,
  version: count,
  createdBy: user,
  createdAt: instant,
  updatedAt: instant,
});
export const testCaseSchema = testCaseSummarySchema.extend({
  preconditionMd: z.string().nullable(),
  steps: z.array(z.object({ stepId: z.string(), action: z.string(), expected: z.string() })),
  sourceRefs: z.array(
    z.object({
      kind: z.enum(['requirement', 'prd', 'prototype']),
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
export const testCaseAiSourceRefSchema = z.object({
  kind: z.enum(['requirement', 'prd', 'prototype']),
  id: z.string(),
  name: z.string(),
  location: z.string().nullable().optional(),
});
export const caseDraftSchema = z.object({
  businessModuleId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  priority,
  method: z.enum(['api', 'browser', 'script', 'manual']),
  preconditionMd: z.string().nullable().optional(),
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
  sourceRefs: testCaseSchema.shape.sourceRefs.optional(),
  applicabilityMd: z.string().nullable().optional(),
});
export const beforeCaseSchema = caseDraftSchema.extend({
  businessModuleId: z.uuid().nullable(),
});
export const generationProposalSchema = z
  .object({
    proposalId: z.string(),
    operation: z.enum(['add', 'update', 'retire']),
    businessModuleId: z.uuid().nullable(),
    targetCaseId: z.uuid().nullable().optional(),
    targetCaseTitle: z.string().nullable().optional(),
    sourceRefs: z.array(testCaseAiSourceRefSchema).default([]),
    reason: z.string(),
    beforeCase: beforeCaseSchema.nullable().optional(),
    caseDraft: caseDraftSchema.nullable().optional(),
  })
  .superRefine((proposal, ctx) => {
    if (proposal.operation !== 'retire' && !proposal.businessModuleId)
      ctx.addIssue({
        code: 'custom',
        path: ['businessModuleId'],
        message: '新增或修改建议必须归属业务模块。',
      });
  });
export const generationOutputSchema = z.object({ proposals: z.array(generationProposalSchema) });
export const generationSchema = z.object({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success']),
  output: generationOutputSchema.nullable().optional(),
});
export const impactAnalysisSchema = z.object({
  requestId: z.uuid(),
  status: z.enum(['processing', 'success']),
  output: z
    .object({
      summary: z.string(),
      changedSources: z.array(testCaseAiSourceRefSchema),
      moduleImpacts: z.array(
        z.object({
          businessModuleId: z.uuid(),
          reason: z.string(),
          sourceRefs: z.array(testCaseAiSourceRefSchema),
        }),
      ),
      caseIssues: z.array(
        z.object({
          targetCaseId: z.uuid(),
          suggestedOperation: z.enum(['update', 'retire']),
          reason: z.string(),
          sourceRefs: z.array(testCaseAiSourceRefSchema),
        }),
      ),
      questions: z.array(z.string()),
    })
    .nullable()
    .optional(),
});
export const testCaseAiRequestSchema = z.object({
  requestId: z.uuid(),
  phase: z.enum(['initial', 'impact_analysis', 'incremental']),
  status: z.enum(['processing', 'success', 'failed', 'invalid']),
  errorCode: z.string().nullable(),
  confirmedAt: instant.nullable(),
  sourceWarnings: z.array(z.string()),
  analysis: impactAnalysisSchema.shape.output.optional(),
  output: generationOutputSchema.nullable().optional(),
});
export const changeNoticeSchema = z
  .object({
    revision: count,
    changes: z.array(
      z.object({
        sourceKind: z.enum(['requirement', 'prd', 'prototype']),
        sourceName: z.string().nullable(),
        action: z.enum(['update', 'add', 'replace', 'delete']),
        changedFields: z.array(z.string()),
        createdAt: instant,
      }),
    ),
  })
  .nullable();
export const testCaseAiContextSchema = z.object({
  hasCases: z.boolean(),
  hasBusinessModules: z.boolean(),
  latestChangeRevision: count,
  changeNotice: changeNoticeSchema,
  capabilities: z.object({
    initial: z.boolean(),
    impactAnalysis: z.boolean(),
    incremental: z.boolean(),
  }),
});
export const contentChangeReadSchema = testCaseAiContextSchema.pick({
  latestChangeRevision: true,
  changeNotice: true,
});
export type TestCaseSummary = z.infer<typeof testCaseSummarySchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type TestCaseList = z.infer<typeof testCaseListSchema>;
export type Generation = z.infer<typeof generationSchema>;
export type GenerationProposal = z.infer<typeof generationProposalSchema>;
export type TestCaseAiContext = z.infer<typeof testCaseAiContextSchema>;
export type TestCaseAiRequest = z.infer<typeof testCaseAiRequestSchema>;
export type ImpactAnalysis = z.infer<typeof impactAnalysisSchema>;
export type TestCaseListQuery = NonNullable<
  NonNullable<operations['listTestCases']['parameters']>['query']
>;
