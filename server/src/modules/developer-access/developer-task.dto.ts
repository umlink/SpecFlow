import { z } from 'zod';
import { taskStateResult } from '../tasks/dto/tasks.dto.js';
import { taskExecutionStatus } from '../work-items/work-item-status.js';
const uuid = z.uuid().transform((value) => value.toLowerCase());
const sources = z
  .array(z.strictObject({ resourceId: uuid, contentRevision: z.number().int().positive() }))
  .max(100)
  .refine(
    (items) => new Set(items.map((item) => item.resourceId)).size === items.length,
    'Duplicate PRD sources',
  )
  .transform((items) => [...items].sort((a, b) => a.resourceId.localeCompare(b.resourceId)))
  .default([]);
const base = z.strictObject({
  projectId: uuid,
  taskId: uuid,
  expectedVersion: z.number().int().nonnegative(),
  requirementVersion: z.number().int().nonnegative().nullable().default(null),
  sources,
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,64}$/),
});
export const updateMyTaskInput = base
  .extend({
    to: taskExecutionStatus,
    blockedReason: z.string().trim().min(1).max(10000).nullable().default(null),
  })
  .refine(
    (input) => input.to !== 'blocked' || Boolean(input.blockedReason),
    'Blocked reason is required',
  );
const link = z
  .string()
  .url()
  .max(1000)
  .refine((value) => {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  }, 'Only HTTP(S) links without credentials are allowed');
export const completeMyTaskInput = base.extend({
  summary: z.string().trim().min(1).max(4000),
  checks: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(200),
        command: z.string().trim().min(1).max(1000).nullable().default(null),
        status: z.enum(['passed', 'failed', 'not_run']),
        result: z.string().trim().min(1).max(1000),
      }),
    )
    .max(20)
    .default([]),
  unverified: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  links: z.array(link).max(5).default([]),
  clientName: z.string().trim().min(1).max(100).default('未提供'),
});
export const developerTaskCommit = z.strictObject({
  task: taskStateResult,
  commentId: z.uuid().nullable(),
});
export type UpdateMyTaskInput = z.infer<typeof updateMyTaskInput>;
export type CompleteMyTaskInput = z.infer<typeof completeMyTaskInput>;
