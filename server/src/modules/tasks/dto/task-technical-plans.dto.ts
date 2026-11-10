import { z } from 'zod';
import { markdownSchema } from '../../work-items/work-item.dto.js';
import { taskStatus } from '../../work-items/work-item-status.js';
export const technicalPlanStatus = z.enum(['missing', 'ready', 'stale']);
export const technicalPlanSummary = z.strictObject({
  status: technicalPlanStatus,
  revision: z.number().int().nonnegative(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export const technicalPlanResponse = technicalPlanSummary.extend({
  taskId: z.uuid(),
  taskVersion: z.number().int().nonnegative(),
  contextHash: z.string().regex(/^[a-f0-9]{64}$/),
  bodyMd: z.string().nullable(),
});
export const saveTechnicalPlan = z.strictObject({
  version: z.number().int().nonnegative(),
  contextHash: z.string().regex(/^[a-f0-9]{64}$/),
  bodyMd: markdownSchema.refine((s) => Boolean(s.trim()), 'Plan body is required'),
});
export const developerPlanQuery = z.strictObject({ projectId: z.uuid(), taskId: z.uuid() });
export const developerPlanSave = saveTechnicalPlan.extend({
  projectId: z.uuid(),
  taskId: z.uuid(),
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
export const technicalPlansQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2048).optional(),
});
export const requirementPlansResponse = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: z.string(),
      title: z.string(),
      status: taskStatus,
      assignee: z.strictObject({ id: z.uuid(), displayName: z.string() }).nullable(),
      plan: technicalPlanSummary,
    }),
  ),
  total: z.number().int().nonnegative(),
  missing: z.number().int().nonnegative(),
  pageInfo: z.strictObject({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
});
