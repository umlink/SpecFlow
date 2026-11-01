import { z } from 'zod';
import { aiRequestStatus } from '../ai-request-status.js';
import { taskCreate, taskResponse } from '../../tasks/dto/tasks.dto.js';
import { versionSchema } from './ai.dto.js';
export const selectedPrd = z.strictObject({
  resourceId: z.uuidv7(),
  contentRevision: versionSchema,
});
export const breakdownBody = z.strictObject({
  sourceVersion: versionSchema,
  selectedPrds: z.array(selectedPrd).max(50).default([]),
});
export const draftSchema = taskCreate
  .pick({ title: true, descriptionMd: true, priority: true, estimateHours: true })
  .strict();
export const sourcedDraftSchema = draftSchema.extend({
  sourceIds: z.array(z.string().min(1).max(100)).min(1).max(100),
});
export const breakdownAssessment = z.strictObject({
  requirement: z.string().trim().min(1).max(1000),
  coverage: z.enum(['covered', 'partial', 'uncovered', 'uncertain']),
  taskIds: z.array(z.uuidv7()).max(100),
  sourceIds: z.array(z.string().min(1).max(100)).min(1).max(100),
  explanation: z.string().trim().min(1).max(4000),
});
export const breakdownSource = z.object({
  sourceId: z.string(),
  name: z.string(),
  category: z.enum(['brief', 'prd', 'prototype']),
  resourceId: z.uuidv7().nullable(),
  contentRevision: versionSchema,
});
export const breakdownOutput = z.strictObject({
  assessment: z.array(breakdownAssessment).max(80),
  questions: z.array(z.string().trim().min(1).max(2000)).max(20),
  drafts: z.array(sourcedDraftSchema).max(8),
});
export const breakdownResponse = z.union([
  z.strictObject({
    requestId: z.uuid(),
    sourceVersion: versionSchema,
    status: z.literal('success'),
    drafts: z.array(sourcedDraftSchema).max(8),
    assessment: z.array(breakdownAssessment).max(80),
    questions: z.array(z.string()).max(20),
    sources: z.array(breakdownSource),
    contextHash: z.string().length(64),
    staticPrototypeOnly: z.literal(true),
  }),
  z.strictObject({
    requestId: z.uuid(),
    sourceVersion: versionSchema,
    status: z.literal('processing'),
  }),
]);
export const breakdownPreviewSchema = z.object({
  assessment: z
    .array(
      z.object({
        requirement: z.string().max(1000).default(''),
        explanation: z.string().max(4000).default(''),
      }),
    )
    .max(80)
    .default([]),
  questions: z.array(z.string().max(2000)).max(20).default([]),
  drafts: z
    .array(
      z.object({
        title: z.string().max(200).default(''),
        descriptionMd: z.string().max(102400).nullable().default(null),
      }),
    )
    .max(8)
    .default([]),
});
export const breakdownRequestStatus = z.object({
  requestId: z.uuid(),
  status: aiRequestStatus,
  errorCode: z.string().nullable(),
  resultUnavailable: z.boolean(),
});
export const breakdownStreamEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuidv7() }),
  z.object({ type: z.literal('preview'), progress: breakdownPreviewSchema }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: breakdownResponse }),
  z.object({
    type: z.literal('error'),
    status: z.number().int(),
    code: z.number().int(),
    requestId: z.uuidv7().nullable(),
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
