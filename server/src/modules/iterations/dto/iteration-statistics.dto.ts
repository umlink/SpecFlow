import { z } from 'zod';
const count = z.number().int().nonnegative();
export const iterationSummary = z.strictObject({
  taskCount: count,
  completedCount: count,
  cancelledCount: count,
  remainingCount: count,
  unestimatedCount: count,
  requirementCount: count,
  completedRequirementCount: count,
  cancelledRequirementCount: count,
  remainingRequirementCount: count,
  requirementCompletionRate: z.string().nullable(),
  estimateHours: z.string(),
  actualHours: z.string(),
  cancelledActualHours: z.string(),
  timeBasis: z.literal('task_work_date_range'),
  dateRange: z.strictObject({ startDate: z.string(), endDate: z.string() }),
  statsAsOf: z.string(),
  nonExclusive: z.literal(true),
  timezone: z.string(),
});

export const plannedIterationSummary = iterationSummary.extend({
  actualHours: z.null(),
  cancelledActualHours: z.null(),
  timeBasis: z.null(),
  dateRange: z.null(),
});
