import { taskStatus, requirementStatus } from '../work-item-status.js';
import { z } from 'zod';
import { versionBody } from '../work-item.dto.js';
export const requirementTransition = versionBody.extend({
  to: requirementStatus.exclude(['cancelled']),
  confirmCompletion: z.boolean().optional(),
});
export const requirementReopen = versionBody.extend({
  target: requirementStatus.extract(['draft', 'confirmed', 'in_progress']),
});
export const cancelBody = versionBody.extend({ confirm: z.literal(true) });
export const requirementMove = versionBody.extend({ iterationId: z.uuid().nullable() });
export const taskTransition = versionBody.extend({
  to: taskStatus.exclude(['cancelled']),
  blockedReason: z.string().trim().min(1).max(10000).optional(),
});
export const taskReopen = versionBody.extend({ confirm: z.literal(true) });
