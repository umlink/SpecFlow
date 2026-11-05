import { iterationStatus } from '../iteration-status.js';
import { iterationSummary, plannedIterationSummary } from './iteration-statistics.dto.js';
import { z } from 'zod';
import { calendarDate } from '../../../common/utils/calendar.js';
import { businessCodeSchema } from '../../work-items/business-code.js';
const date = z.string().refine((value) => {
  try {
    calendarDate(value);
    return true;
  } catch {
    return false;
  }
}, 'Invalid calendar date');
const goal = z
  .string()
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 100 * 1024, 'Markdown is too large.');
const attachments = z.strictObject({ mountIds: z.array(z.uuid()).max(100) });
export const iterationCreateSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    goalMd: goal.nullable().optional(),
    plannedStartDate: date,
    plannedEndDate: date,
    attachments: attachments.default({ mountIds: [] }),
  })
  .refine((value) => value.plannedEndDate >= value.plannedStartDate, 'Invalid date range');
export const iterationPatchSchema = z.strictObject({
  version: z.number().int().nonnegative(),
  name: z.string().trim().min(1).max(120).optional(),
  goalMd: goal.nullable().optional(),
  plannedStartDate: date.optional(),
  plannedEndDate: date.optional(),
  attachments: attachments.optional(),
});
export const iterationListQuery = z.strictObject({
  q: z.string().trim().max(100).optional(),
  code: businessCodeSchema.optional(),
  status: iterationStatus.optional(),
  offset: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const iterationDeleteQuery = z.strictObject({
  version: z.coerce.number().int().nonnegative(),
});
export const iterationResponseSchema = z.strictObject({
  summary: z.union([iterationSummary, plannedIterationSummary]).nullable().optional(),
  id: z.uuid(),
  code: businessCodeSchema,
  name: z.string(),
  goalMd: z.string().nullable(),
  status: iterationStatus,
  plannedStartDate: z.string(),
  plannedEndDate: z.string(),
  actualStartedAt: z.string().nullable(),
  actualEndedAt: z.string().nullable(),
  version: z.number().int().nonnegative(),
  currentExecution: z
    .strictObject({
      startedAt: z.string(),
      endedAt: z.string().nullable(),
      closeSeq: z.number().int().positive().nullable(),
    })
    .nullable(),
  requirementCount: z.number().int().nonnegative(),
  taskCount: z.number().int().nonnegative(),
});
export const iterationListItemSchema = iterationResponseSchema.omit({ goalMd: true });
export const iterationListResponse = z.strictObject({
  items: z.array(iterationListItemSchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type IterationCreate = z.infer<typeof iterationCreateSchema>;
export type IterationPatch = z.infer<typeof iterationPatchSchema>;

export const velocityResponse = z.strictObject({
  unit: z.literal('tasks'),
  basis: z.literal('latest_close_snapshot_per_iteration'),
  items: z
    .array(
      z.strictObject({
        iterationId: z.uuid(),
        code: z.string(),
        name: z.string(),
        closeSeq: z.number().int().nonnegative(),
        closedAt: z.string(),
        completedCount: z.number().int().nonnegative(),
      }),
    )
    .max(12),
});
