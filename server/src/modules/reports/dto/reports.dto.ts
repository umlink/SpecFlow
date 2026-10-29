import { aiRequestStatus } from '../../ai/ai-request-status.js';
import { z } from 'zod';
import { dateSchema, pageQuery } from '../../work-items/work-item.dto.js';
import {
  riskItemSchema,
  riskTypeSchema,
  thresholdsSchema,
} from '../../insights/dto/insights.dto.js';
export const reportGenerateBody = z
  .strictObject({ periodStart: dateSchema, periodEnd: dateSchema })
  .refine((value) => value.periodStart <= value.periodEnd, 'Invalid date range');
export const progressItemSchema = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  priority: z.string().nullable(),
  statusAtPeriodEnd: z.string(),
  completedInPeriod: z.boolean(),
  reopenedInPeriod: z.boolean(),
  sourceDeleted: z.boolean(),
});
export const progressFactsSchema = z.strictObject({
  completedCount: z.number().int(),
  reopenedCount: z.number().int(),
  inProgressCount: z.number().int(),
  blockedCount: z.number().int(),
  insufficientHistoryCount: z.number().int(),
  items: z.array(progressItemSchema),
});
const bucket = z.strictObject({
  taskCount: z.number().int(),
  estimateHours: z.string(),
  actualHours: z.string(),
  deviationHours: z.string(),
  deviationApplicable: z.boolean(),
});
export const reportTimeSchema = z.strictObject({
  interval: z.strictObject({
    totalHours: z.string(),
    taskHours: z.string(),
    nonTaskHours: z.string(),
    cancelledTaskHours: z.string(),
  }),
  cumulative: z.strictObject({
    label: z.literal('整个任务累计'),
    active: bucket,
    cancelled: bucket,
    unestimated: bucket,
  }),
});
export const reportRiskSchema = z.strictObject({
  dataAsOf: z.string(),
  basis: z.literal('current_at_generation'),
  total: z.number().int(),
  counts: z.record(riskTypeSchema, z.number().int()),
  items: z.array(riskItemSchema),
  thresholds: thresholdsSchema,
  overloadDetails: z.literal('omitted_member_dimension'),
});
export const reportStatsSchema = z.strictObject({
  schemaVersion: z.literal(1),
  timezone: z.string(),
  statsAsOf: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  periodEndExclusiveAt: z.string(),
  titleBasis: z.literal('current_at_generation'),
  progress: z.strictObject({ tasks: progressFactsSchema, requirements: progressFactsSchema }),
  time: reportTimeSchema,
  risks: reportRiskSchema,
  timeAggregationSent: z.boolean(),
});
export const reportNarrativeSchema = z.strictObject({
  summary: z.string().max(20000),
  progress: z.string().max(20000),
  risks: z.string().max(20000),
  nextSteps: z.string().max(20000),
});
export const reportSummarySchema = z.strictObject({
  id: z.uuid(),
  periodStart: z.string(),
  periodEnd: z.string(),
  generatedAt: z.string(),
  generatedBy: z.strictObject({ id: z.uuid(), displayName: z.string() }),
  providerName: z.string().nullable(),
  model: z.string().nullable(),
  timezone: z.string(),
  needsHumanReview: z.literal(true),
});
export const reportResponseSchema = reportSummarySchema.extend({
  contentMd: z.string(),
  stats: reportStatsSchema,
});
export const reportListQuery = z.strictObject(pageQuery);
export const reportListResponse = z.strictObject({
  items: z.array(reportSummarySchema),
  total: z.number().int(),
  pageInfo: z.strictObject({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
});
export const reportRequestSchema = z.strictObject({
  requestId: z.uuid(),
  status: aiRequestStatus,
  reportId: z.uuid().optional(),
  errorCode: z.string().optional(),
  resultUnavailable: z.boolean().optional(),
});
export const reportGenerateResponse = z.union([
  reportRequestSchema,
  z.strictObject({ requestId: z.null(), status: z.literal('empty'), message: z.string() }),
]);
