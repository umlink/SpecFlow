import { z } from 'zod';
import { defectCiCallback, defectQuery, defectTransition } from '../defects/dto/defects.dto.js';

export const listDefectsInput = defectQuery.extend({ projectId: z.uuid() });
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
export type UpdateMyDefectWorkInput = z.infer<typeof updateMyDefectWorkInput>;
export type ReportMyDefectFixInput = z.infer<typeof reportMyDefectFixInput>;
