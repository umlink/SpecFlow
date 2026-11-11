import { z } from 'zod';
import { aiRequestStatus } from '../ai-request-status.js';
import { taskCreate, taskResponse } from '../../tasks/dto/tasks.dto.js';
import { versionSchema } from './ai.dto.js';
export const selectedPrd = z.strictObject({
  resourceId: z.uuidv7(),
  contentRevision: versionSchema,
});
export const draftSchema = taskCreate
  .pick({ title: true, descriptionMd: true, priority: true, estimateHours: true })
  .strict();
/** One chat turn. Assistant answers may be long because they can carry a Markdown analysis. */
export const breakdownMessage = z.strictObject({
  role: z.enum(['user', 'assistant']),
  contentMd: z.string().trim().min(1).max(20000),
  /** The assistant's current draft set, so later turns can refine it. */
  drafts: z.array(draftSchema).max(8).optional(),
});
export const breakdownBody = z
  .strictObject({
    sourceVersion: versionSchema,
    selectedPrds: z.array(selectedPrd).max(50).default([]),
    messages: z.array(breakdownMessage).min(1).max(20),
  })
  .refine((body) => body.messages.at(-1)?.role === 'user', {
    message: 'The latest message must come from the user.',
  })
  .refine(
    (body) => body.messages.every((message) => message.role === 'assistant' || !message.drafts),
    {
      message: 'Only assistant history may carry drafts.',
    },
  );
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
/**
 * Prefer answerMd first for early SSE previews. The decoder also accepts other
 * top-level field orders without exposing nested fields or raw JSON.
 */
export const breakdownOutput = z.strictObject({
  answerMd: z.string().trim().min(1).max(65536),
  questions: z.array(z.string().trim().min(1).max(2000)).max(20).default([]),
  drafts: z.array(sourcedDraftSchema).max(8).default([]),
  assessment: z.array(breakdownAssessment).max(80).default([]),
});
export const breakdownResponse = z.union([
  z.strictObject({
    requestId: z.uuid(),
    sourceVersion: versionSchema,
    status: z.literal('success'),
    answerMd: z.string(),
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
export const breakdownRequestStatus = z.object({
  requestId: z.uuid(),
  status: aiRequestStatus,
  errorCode: z.string().nullable(),
  resultUnavailable: z.boolean(),
});
export const breakdownStreamEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuidv7() }),
  z.object({ type: z.literal('preview'), text: z.string().max(65536) }),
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
