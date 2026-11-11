import { z } from 'zod';
import { assistantPayload } from './requirement-assistant-drafts.dto.js';
import { aiRequestStatus } from '../ai-request-status.js';

const version = z.number().int().nonnegative().max(4294967295);
export const analysisCreate = z.strictObject({
  title: z.string().trim().min(1).max(200).default('AI 助手'),
});
export const analysisQuery = z.strictObject({
  cursor: z.uuidv7().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const analysisDelete = z.strictObject({ version: z.coerce.number().int().nonnegative() });
export const analysisInput = z
  .strictObject({
    intent: z.enum(['discussion', 'breakdown']).default('discussion'),
    draftVersion: version.optional(),
    conversationVersion: version,
    question: z.string().trim().min(1).max(8000),
    context: z
      .strictObject({
        mode: z.enum(['all', 'selected']),
        includeLinkedTasks: z.boolean().optional(),
        includePrototypes: z.boolean().optional(),
        requirementVersion: version,
        prdVersion: version,
        documents: z
          .array(z.strictObject({ resourceId: z.uuidv7(), contentRevision: version }))
          .max(50)
          .optional(),
      })
      .refine((c) =>
        c.mode === 'selected' ? c.documents !== undefined : c.documents === undefined,
      ),
  })
  .refine((b) => b.intent !== 'breakdown' || b.draftVersion !== undefined, {
    message: 'Breakdown requires draftVersion',
  });
export const analysisCitation = z.object({
  sourceId: z.string(),
  headingId: z.string().optional(),
});
export const analysisOutput = z.object({
  answerMd: z.string().trim().min(1).max(65536),
  citations: z.array(analysisCitation).max(100),
});
export const analysisSource = z.object({
  sourceId: z.string(),
  category: z.enum(['brief', 'prd', 'prototype', 'task']).optional(),
  taskId: z.string().optional(),
  resourceId: z.uuidv7().nullable(),
  name: z.string(),
  contentRevision: version,
  attachmentId: z.uuidv7().nullable(),
  sha256: z.string(),
  headings: z.array(z.object({ id: z.string(), title: z.string(), level: z.number() })),
});
export const analysisManifest = z.object({
  historyBasisHash: z.string().optional(),
  requirementVersion: version,
  prdVersion: version,
  mode: z.enum(['all', 'selected']),
  sources: z.array(analysisSource),
  citations: z.array(analysisCitation).default([]),
});
export const analysisConversation = z.object({
  id: z.uuidv7(),
  title: z.string(),
  version,
  nextSequence: version,
  draftVersion: version.default(0),
  inFlightRequestId: z.uuidv7().nullable(),
  updatedAt: z.iso.datetime(),
});
export const analysisConversationList = z.object({
  items: z.array(analysisConversation),
  nextCursor: z.uuidv7().nullable(),
});
export const analysisMessage = z.object({
  id: z.uuidv7(),
  sequence: version,
  role: z.enum(['user', 'assistant']),
  intent: z.enum(['discussion', 'breakdown']).default('discussion'),
  payload: assistantPayload.nullable().default(null),
  contentMd: z.string(),
  aiRequestId: z.uuidv7().nullable(),
  status: z.enum(['pending', 'completed', 'failed', 'cancelled', 'invalid']),
  sourceManifest: analysisManifest.nullable(),
  contextHash: z.string(),
  createdAt: z.iso.datetime(),
});
export const analysisMessageList = z.object({
  conversation: analysisConversation,
  items: z.array(analysisMessage),
  nextCursor: z.uuidv7().nullable(),
});
export const analysisRequest = z.object({
  intent: z.enum(['discussion', 'breakdown']),
  conversationVersion: version,
  draftVersion: version,
  requestId: z.uuidv7(),
  status: aiRequestStatus,
  messageId: z.uuidv7().nullable(),
  errorCode: z.string().nullable(),
});
export const analysisStreamEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuidv7() }),
  z.object({ type: z.literal('preview'), text: z.string().max(65536) }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: analysisRequest }),
  z.object({
    type: z.literal('error'),
    status: z.number().int(),
    code: z.number().int(),
    requestId: z.uuidv7().nullable(),
  }),
]);
