import { z } from 'zod';
import {
  defectCiCallback,
  defectQuery,
  defectResponse,
  defectTransition,
  defectScene,
  defectCategory,
} from '../defects/dto/defects.dto.js';
import { businessCodeSchema } from '../work-items/business-code.js';
import { defectStatus } from '../defects/defect-status.js';

export const listDefectsInput = defectQuery.extend({ projectId: z.uuid() });
/** Cross-project: no projectId, so the answer to "what do I need to fix" does not start with a project choice. */
export const myDefectsInput = z.strictObject({
  code: businessCodeSchema.optional(),
  status: z.array(defectStatus).min(1).max(6).optional(),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2048).optional(),
});
export const getDefectContextInput = z.strictObject({
  projectId: z.uuid(),
  defectId: z.uuid(),
});
export const developerDefectContextResponse = defectResponse.extend({ readOnly: z.boolean() });
export const updateMyDefectWorkInput = defectTransition.extend({
  to: defectStatus.exclude(['closed']),
  projectId: z.uuid(),
  defectId: z.uuid(),
  idempotencyKey: z.string().min(1).max(64),
});
export const reportMyDefectFixInput = defectCiCallback.extend({
  projectId: z.uuid(),
  defectId: z.uuid(),
  idempotencyKey: z.string().min(1).max(64),
});

export type ListDefectsInput = z.infer<typeof listDefectsInput>;
export type MyDefectsInput = z.infer<typeof myDefectsInput>;
export type UpdateMyDefectWorkInput = z.infer<typeof updateMyDefectWorkInput>;
export type ReportMyDefectFixInput = z.infer<typeof reportMyDefectFixInput>;

// Dedicated REST actions never close/reopen defects or skip the verified-fix path.
export const developerDefectStateInput = updateMyDefectWorkInput
  .extend({
    to: z.enum(['in_progress', 'waiting_design']),
    resolution: z.literal('design_change_required').nullable().optional(),
  })
  .refine(
    (value) => value.to !== 'waiting_design' || value.resolution === 'design_change_required',
    'Waiting for design requires an explicit conclusion',
  );
export const developerDefectFixInput = reportMyDefectFixInput
  .extend({
    summaryMd: z.string().trim().min(1).max(10000),
    checks: defectCiCallback.shape.checks.unwrap().max(20).default([]),
  })
  .refine(
    (value) =>
      value.result !== 'fix_available' ||
      (value.checks.length > 0 && value.checks.every((check) => check.status === 'passed')),
    'A fix requires actual checks, all passed; other results must use not_fixed',
  );
export const myDefectsResponse = z.strictObject({
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      code: z.string(),
      projectId: z.uuid(),
      title: z.string(),
      status: defectStatus,
      severity: z.string(),
      scene: defectScene,
      category: defectCategory.nullable(),
      priority: z.string(),
      version: z.number().int(),
      updatedAt: z.iso.datetime(),
      requirementCodeSnapshot: z.string().nullable(),
      requirementTitleSnapshot: z.string().nullable(),
      projectKey: z.string().nullable(),
      projectName: z.string().nullable(),
    }),
  ),
  total: z.number().int().nonnegative(),
  statuses: z.array(defectStatus),
  pageInfo: z.strictObject({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
});
