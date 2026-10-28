import { z } from 'zod';
import { versionBody } from '../work-item.dto.js';
export const requirementTransition = versionBody.extend({
  to: z.enum(['draft', 'confirmed', 'in_progress', 'done']),
  confirmCompletion: z.boolean().optional(),
});
export const requirementReopen = versionBody.extend({
  target: z.enum(['draft', 'confirmed', 'in_progress']),
});
export const cancelBody = versionBody.extend({ confirm: z.literal(true) });
export const requirementMove = versionBody.extend({ iterationId: z.uuid().nullable() });
export const taskTransition = versionBody.extend({
  to: z.enum(['todo', 'in_progress', 'blocked', 'done']),
  blockedReason: z.string().trim().min(1).max(10000).optional(),
});
export const taskReopen = versionBody.extend({ confirm: z.literal(true) });
