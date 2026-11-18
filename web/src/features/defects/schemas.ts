import { prioritySchema as defectPrioritySchema } from '@/lib/work-item-definitions';
import { documentsSchema } from '@/lib/rich-text';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

const instant = z.iso.datetime({ offset: true });
const userSummary = z.object({ id: z.uuid(), displayName: z.string() });
const pageInfo = z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() });
export const defectStatusSchema = z.enum([
  'reported',
  'in_progress',
  'waiting_design',
  'ready_for_retest',
  'closed',
  'reopened',
]);
export const defectResolutionSchema = z.enum([
  'fixed',
  'not_a_bug',
  'duplicate',
  'cannot_reproduce',
  'wont_fix',
  'design_change_required',
]);
export const defectSeveritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export const defectSceneSchema = z.enum(['online', 'offline']);
export const defectSceneLabels = { online: '线上', offline: '线下' } as const;

const sourceSchema = z
  .object({
    testCaseId: z.uuid().nullable(),
    caseCode: z.string().nullable(),
    caseTitle: z.string().nullable(),
  })
  .nullable();
const relatedSchema = z.object({ id: z.uuid(), code: z.string(), title: z.string() }).nullable();
export const defectSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  projectId: z.uuid(),
  title: z.string(),
  status: defectStatusSchema,
  resolution: defectResolutionSchema.nullable(),
  severity: defectSeveritySchema,
  scene: defectSceneSchema,
  priority: defectPrioritySchema,
  reporter: userSummary,
  assignee: userSummary.nullable(),
  requirement: relatedSchema,
  requirementSnapshot: z
    .object({ code: z.string().nullable(), title: z.string().nullable() })
    .nullable(),
  source: sourceSchema,
  version: z.number().int().nonnegative(),
  createdBy: userSummary,
  createdAt: instant,
  updatedAt: instant,
}) satisfies z.ZodType<
  operations['listDefects']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const defectListSchema = z.object({
  items: z.array(defectSummarySchema),
  total: z.number().int().nonnegative(),
  pageInfo,
}) satisfies z.ZodType<
  operations['listDefects']['responses'][200]['content']['application/json']['data']
>;
export const defectDetailSchema = defectSummarySchema.extend({
  documents: documentsSchema,
  descriptionMd: z.string().nullable(),
  expectedMd: z.string().nullable(),
  actualMd: z.string().nullable(),
  reproStepsMd: z.string().nullable(),
  environmentMd: z.string().nullable(),
  resolutionReasonMd: z.string().nullable(),
  latestFix: z
    .object({
      commitSha: z.string().nullable(),
      branch: z.string().nullable(),
      pullRequestUrl: z.string().nullable(),
      ciRunUrl: z.string().nullable(),
      summaryMd: z.string().nullable(),
      clientName: z.string().nullable(),
      reportedAt: instant.nullable(),
    })
    .nullable(),
  startedAt: instant.nullable(),
  fixedAt: instant.nullable(),
  closedAt: instant.nullable(),
}) satisfies z.ZodType<
  operations['getDefect']['responses'][200]['content']['application/json']['data']
>;
export const defectHistorySchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      fromStatus: defectStatusSchema.nullable(),
      toStatus: defectStatusSchema,
      resolution: defectResolutionSchema.nullable(),
      reasonMd: z.string().nullable(),
      action: z.enum(['transition', 'edit', 'fix_available', 'not_fixed']),
      evidence: z
        .object({
          commitSha: z.string().nullable(),
          branch: z.string().nullable(),
          pullRequestUrl: z.string().nullable(),
          ciRunUrl: z.string().nullable(),
          clientName: z.string().nullable(),
          checks: z.array(
            z.object({
              name: z.string(),
              status: z.enum(['passed', 'failed', 'skipped', 'unknown']),
              details: z.string().nullable().optional(),
            }),
          ),
        })
        .nullable(),
      actor: userSummary,
      source: z.string(),
      createdAt: instant,
    }),
  ),
  total: z.number().int().nonnegative(),
  pageInfo,
});
export type DefectStatus = z.infer<typeof defectStatusSchema>;
export type DefectResolution = z.infer<typeof defectResolutionSchema>;
export type DefectSeverity = z.infer<typeof defectSeveritySchema>;
export type DefectScene = z.infer<typeof defectSceneSchema>;
export type DefectPriority = z.infer<typeof defectPrioritySchema>;
export type DefectSummary = z.infer<typeof defectSummarySchema>;
export type DefectDetail = z.infer<typeof defectDetailSchema>;
export type DefectHistory = z.infer<typeof defectHistorySchema>;

export { defectPrioritySchema };
