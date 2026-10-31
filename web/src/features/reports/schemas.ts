import { z } from 'zod';
import type { operations } from '@/lib/api/schema';
import { riskItemSchema, riskTypeSchema } from '@/features/projects/schemas';
import { riskThresholdsSchema } from '@/features/risks/schemas';

const count = z.number().int().nonnegative();
const amount = z.string();
const date = z.iso.date();
const person = z.object({ id: z.uuid(), displayName: z.string() });
const progressItemSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  priority: z.string().nullable(),
  statusAtPeriodEnd: z.string(),
  completedInPeriod: z.boolean(),
  reopenedInPeriod: z.boolean(),
  sourceDeleted: z.boolean(),
});
const progressFactsSchema = z.object({
  completedCount: count,
  reopenedCount: count,
  inProgressCount: count,
  blockedCount: count,
  insufficientHistoryCount: count,
  items: z.array(progressItemSchema),
});
const bucketSchema = z.object({
  taskCount: count,
  estimateHours: amount,
  actualHours: amount,
  deviationHours: amount,
  deviationApplicable: z.boolean(),
});
export const reportSummarySchema = z.object({
  id: z.uuid(),
  periodStart: date,
  periodEnd: date,
  generatedAt: z.iso.datetime({ offset: true }),
  generatedBy: person,
  providerName: z.string().nullable(),
  model: z.string().nullable(),
  timezone: z.string(),
  needsHumanReview: z.literal(true),
}) satisfies z.ZodType<
  operations['listWeeklyReports']['responses'][200]['content']['application/json']['data']['items'][number]
>;
export const reportDetailSchema = reportSummarySchema.extend({
  contentMd: z.string(),
  stats: z.object({
    schemaVersion: z.literal(1),
    timezone: z.string(),
    statsAsOf: z.iso.datetime({ offset: true }),
    periodStart: z.string(),
    periodEnd: z.string(),
    periodEndExclusiveAt: z.iso.datetime({ offset: true }),
    titleBasis: z.literal('current_at_generation'),
    progress: z.object({ tasks: progressFactsSchema, requirements: progressFactsSchema }),
    time: z.object({
      interval: z.object({
        totalHours: amount,
        taskHours: amount,
        nonTaskHours: amount,
        cancelledTaskHours: amount,
      }),
      cumulative: z.object({
        label: z.literal('整个任务累计'),
        active: bucketSchema,
        cancelled: bucketSchema,
        unestimated: bucketSchema,
      }),
    }),
    risks: z.object({
      dataAsOf: z.string(),
      basis: z.literal('current_at_generation'),
      total: count,
      counts: z.record(riskTypeSchema, count),
      items: z.array(riskItemSchema),
      thresholds: riskThresholdsSchema,
      overloadDetails: z.literal('omitted_member_dimension'),
    }),
    timeAggregationSent: z.boolean(),
  }),
}) satisfies z.ZodType<
  operations['getWeeklyReport']['responses'][200]['content']['application/json']['data']
>;
export const reportListSchema = z.object({
  items: z.array(reportSummarySchema),
  total: count,
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
}) satisfies z.ZodType<
  operations['listWeeklyReports']['responses'][200]['content']['application/json']['data']
>;
const requestStatusSchema = z.enum(['processing', 'success', 'failed', 'invalid']);
export const reportRequestSchema = z.object({
  requestId: z.uuid(),
  status: requestStatusSchema,
  reportId: z.uuid().optional(),
  errorCode: z.string().optional(),
  resultUnavailable: z.boolean().optional(),
}) satisfies z.ZodType<
  operations['getWeeklyReportRequest']['responses'][200]['content']['application/json']['data']
>;
export const reportGenerateResultSchema = z.union([
  reportRequestSchema,
  z.object({ requestId: z.null(), status: z.literal('empty'), message: z.string() }),
]);
export const reportRangeSchema = z
  .object({ periodStart: date, periodEnd: date })
  .refine((value) => value.periodStart <= value.periodEnd, {
    path: ['periodEnd'],
    message: '结束日期不能早于开始日期',
  });
export type ReportSummary = z.infer<typeof reportSummarySchema>;
export type ReportDetail = z.infer<typeof reportDetailSchema>;
export type ReportList = z.infer<typeof reportListSchema>;
export type ReportRequest = z.infer<typeof reportRequestSchema>;
export type ReportGenerateResult = z.infer<typeof reportGenerateResultSchema>;
export type ReportRange = z.infer<typeof reportRangeSchema>;

export const reportProgressSchema = z.object({
  summary: z.string(),
  progress: z.string(),
  risks: z.string(),
  nextSteps: z.string(),
});
export const reportStreamSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuid() }),
  z.object({ type: z.literal('preview'), progress: reportProgressSchema }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: reportGenerateResultSchema }),
  z.object({
    type: z.literal('error'),
    status: z.number(),
    code: z.number(),
    requestId: z.uuid().nullable(),
  }),
]);
export type ReportProgress = z.infer<typeof reportProgressSchema>;
