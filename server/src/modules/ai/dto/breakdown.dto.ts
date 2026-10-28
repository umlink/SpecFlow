import { z } from 'zod';
import { taskCreate, taskResponse } from '../../tasks/dto/tasks.dto.js';
import { versionSchema } from './ai.dto.js';
export const breakdownBody = z.strictObject({ sourceVersion: versionSchema });
export const draftSchema = taskCreate
  .pick({ title: true, descriptionMd: true, priority: true, estimateHours: true })
  .strict();
export const breakdownOutput = z.strictObject({ drafts: z.array(draftSchema).min(2).max(8) });
export const breakdownResponse = z.union([
  z.strictObject({
    requestId: z.uuid(),
    sourceVersion: versionSchema,
    status: z.literal('success'),
    drafts: z.array(draftSchema).min(2).max(8),
  }),
  z.strictObject({
    requestId: z.uuid(),
    sourceVersion: versionSchema,
    status: z.literal('processing'),
  }),
]);
export const confirmBreakdownBody = z.strictObject({
  requestId: z.uuid(),
  sourceVersion: versionSchema,
  tasks: z.array(taskCreate).min(1).max(8),
  confirmCompletedRequirement: z.boolean().optional(),
});
export const confirmBreakdownResponse = z.strictObject({
  requestId: z.uuid(),
  createdTasks: z.array(taskResponse).min(1).max(8),
});
