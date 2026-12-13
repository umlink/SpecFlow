import { z } from 'zod';
import { taskCreate, taskResponse } from '../tasks/dto/tasks.dto.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
export const maxRelatedTasks = 1000;
export const planningTask = taskCreate
  .pick({ title: true, descriptionMd: true, priority: true, estimateHours: true })
  .extend({
    descriptionMd: taskCreate.shape.descriptionMd.default(null),
    estimateHours: z
      .string()
      .regex(/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/)
      .refine(
        (value) => Number(value) >= 0.5 && Number(value) <= 16,
        'Estimate must be between 0.5 and 16 hours',
      ),
    assignment: z.enum(['unassigned', 'me']).default('unassigned'),
  });
export const createRequirementTasksInput = z
  .strictObject({
    projectId: uuid,
    requirementId: uuid,
    sourceVersion: z.number().int().nonnegative(),
    treeVersion: z.number().int().nonnegative().optional(),
    sources: z
      .array(z.strictObject({ resourceId: uuid, contentRevision: z.number().int().positive() }))
      .max(50)
      .refine((items) => new Set(items.map((item) => item.resourceId)).size === items.length)
      .transform((items) => [...items].sort((a, b) => a.resourceId.localeCompare(b.resourceId)))
      .default([]),
    expectedTasks: z
      .array(z.strictObject({ id: uuid, version: z.number().int().nonnegative() }))
      .max(maxRelatedTasks)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length)
      .transform((items) => [...items].sort((a, b) => a.id.localeCompare(b.id))),
    tasks: z.array(planningTask).min(1).max(8),
    confirmCompletedRequirement: z.boolean().default(false),
    idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,64}$/),
  })
  .refine((input) => Buffer.byteLength(JSON.stringify(input)) <= 100 * 1024, 'Plan exceeds 100KiB');

export const planningCommit = z.strictObject({ createdTasks: z.array(taskResponse).min(1).max(8) });
export type CreateRequirementTasksInput = z.infer<typeof createRequirementTasksInput>;
