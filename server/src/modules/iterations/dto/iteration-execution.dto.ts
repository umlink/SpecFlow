import { iterationSummary } from './iteration-statistics.dto.js';
export { iterationSummary } from './iteration-statistics.dto.js';
import { z } from 'zod';
import { iterationResponseSchema } from './iterations.dto.js';
export const executionCommand = z.strictObject({ version: z.number().int().nonnegative() });
export const closeCommand = executionCommand.extend({
  summaryHash: z.string().regex(/^[a-f0-9]{64}$/),
  confirmCarryOver: z.literal(true),
});
const count = z.number().int().nonnegative();
export const closePreview = z.strictObject({
  version: count,
  summaryHash: z.string(),
  summary: iterationSummary,
});
export const burndownResponse = z.strictObject({
  unit: z.literal('tasks'),
  historyInsufficient: z.boolean(),
  plannedOverdue: z.boolean(),
  points: z.array(z.strictObject({ date: z.string(), remaining: z.number().nullable() })),
  idealPoints: z.array(z.strictObject({ date: z.string(), remaining: z.number() })),
});
export const snapshotBody = z.strictObject({
  schemaVersion: z.literal(1),
  iteration: z.strictObject({
    id: z.uuid(),
    name: z.string(),
    plannedStartDate: z.string(),
    plannedEndDate: z.string(),
  }),
  summary: iterationSummary,
  tasks: z.array(
    z.strictObject({
      id: z.uuid(),
      title: z.string(),
      status: z.string(),
      version: count,
      estimateHours: z.string().nullable(),
      actualHours: z.string(),
    }),
  ),
  requirements: z.array(
    z.strictObject({ id: z.uuid(), title: z.string(), status: z.string(), version: count }),
  ),
  burndown: burndownResponse,
});
export const closeResponse = iterationResponseSchema.extend({ closeSnapshotId: z.uuid() });
export const closeListItem = z.strictObject({
  id: z.uuid(),
  closeSeq: count,
  executionStartedAt: z.string(),
  executionEndedAt: z.string(),
  completedCount: count,
  cancelledCount: count,
  remainingCount: count,
  requirementCount: count,
  completedRequirementCount: count,
  cancelledRequirementCount: count,
  remainingRequirementCount: count,
  estimateHours: z.string(),
  actualHours: z.string(),
});
export const closeListResponse = z.strictObject({
  items: z.array(closeListItem),
  total: count,
  offset: count,
  limit: count,
});
export const closeDetail = closeListItem.extend({ snapshot: snapshotBody });
export const closeListQuery = z.strictObject({
  offset: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const burndownQuery = z.strictObject({
  closeSeq: z.coerce.number().int().positive().optional(),
});
