import { prioritySchema as priority } from '@/lib/work-item-definitions';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();

const user = z.object({ id: z.uuid(), displayName: z.string() });
export const testCaseExecutionStatusSchema = z.enum(['pending', 'passed', 'failed']);
export const testCaseSmokeStatusSchema = z.enum([
  'pending',
  'passed',
  'mock_passed',
  'failed',
  'blocked',
]);
export type TestCaseSmokeStatus = z.infer<typeof testCaseSmokeStatusSchema>;

export const testCaseBasisInputSchema = z.string().trim().max(300, '依据不能超过 300 个字符');

export const testCaseStepInputSchema = z.object({
  stepId: z.string().optional(),
  action: z.string().trim().min(1, '请输入操作'),
  expected: z.string().trim().min(4, '预期至少 4 个字符'),
});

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
  smokeStatus: testCaseSmokeStatusSchema,
  version: count,
  createdBy: user,
  createdAt: instant,
  updatedAt: instant,
});
export const testCaseSchema = testCaseSummarySchema.extend({
  latestExecution: z.object({ at: z.iso.datetime(), summaryMd: z.string().nullable() }).optional(),
  smokeNote: z.string().nullable(),
  basisText: z.string().nullable(),
  preconditionMd: z.string().nullable(),
  steps: z.array(z.object({ stepId: z.string(), action: z.string(), expected: z.string() })),
  sourceRefs: z.array(
    z.object({
      kind: z.enum(['requirement', 'prd', 'prototype']),
      id: z.string(),
      ref: z.string().optional(),
    }),
  ),
  updatedBy: user,
});
export const testCaseListSchema = z.object({
  items: z.array(testCaseSummarySchema),
  total: count,
  pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});

export const contentChangeContextSchema = z.object({
  latestChangeRevision: count,
  currentSourceSnapshotId: z.uuid().nullable(),
  changeNotice: z
    .object({
      fromRevision: count,
      toRevision: count,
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
    .nullable(),
});
export const contentChangeReadSchema = contentChangeContextSchema;
export type TestCaseSummary = z.infer<typeof testCaseSummarySchema>;
export type TestCase = z.infer<typeof testCaseSchema>;
export type TestCaseList = z.infer<typeof testCaseListSchema>;
export type TestCaseListQuery = NonNullable<
  NonNullable<operations['listTestCases']['parameters']>['query']
>;
