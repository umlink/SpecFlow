import { z } from 'zod';
import type { operations } from '@/lib/api/schema';
import { riskItemSchema, riskTypeSchema } from '@/features/projects/schemas';

const count = z.number().int().nonnegative();
const instant = z.iso.datetime({ offset: true });
const amount = z.string();
export const riskThresholdsSchema = z.object({
  overloadTaskCount: z.number().int(),
  overloadHours: amount,
  dueSoonDays: z.number().int(),
  completionThreshold: amount,
  overtimeMultiplier: amount,
});
export const riskListSchema = z.object({
  projectId: z.uuid(),
  dataAsOf: instant,
  timezone: z.string(),
  thresholds: riskThresholdsSchema,
  items: z.array(riskItemSchema),
  total: count,
  counts: z.record(riskTypeSchema, count),
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
}) satisfies z.ZodType<
  operations['listProjectRisks']['responses'][200]['content']['application/json']['data']
>;
export type RiskList = z.infer<typeof riskListSchema>;
export type RiskThresholds = z.infer<typeof riskThresholdsSchema>;
export { riskTypeSchema };
export type { RiskItem, RiskType } from '@/features/projects/schemas';
