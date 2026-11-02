import { z } from 'zod';
import { defectCiCallback, defectQuery, defectTransition } from '../defects/dto/defects.dto.js';
import { defectStatus } from '../defects/defect-status.js';

export const listDefectsInput = defectQuery.extend({ projectId: z.uuid() });
/** Cross-project: no projectId, so the answer to "what do I need to fix" does not start with a project choice. */
export const myDefectsInput = z.strictObject({
  status: z.array(defectStatus).min(1).max(6).optional(),
  limit: z.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2048).optional(),
});
export const getDefectContextInput = z.strictObject({
  projectId: z.uuid(),
  defectId: z.uuid(),
});
export const updateMyDefectWorkInput = defectTransition.extend({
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
