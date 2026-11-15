import { prioritySchema } from '@/lib/work-item-definitions';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

export type DraftSave =
  operations['saveRequirementAssistantDrafts']['requestBody']['content']['application/json'];
export type DraftConfirm =
  operations['confirmRequirementAssistantDrafts']['requestBody']['content']['application/json'];
const editableDraft = z.object({
  draftId: z.string(),
  title: z.string(),
  descriptionMd: z.string().nullable().optional(),
  priority: prioritySchema,
  assigneeId: z.string().nullable().optional(),
  estimateHours: z.string().nullable().optional(),
});
export const confirmationSchema = z.object({
  confirmedAt: z.string(),
  createdTasks: z.array(z.object({ draftId: z.string(), id: z.string(), code: z.string() })),
});
export const payloadSchema = z.object({
  schemaVersion: z.literal(1),
  intent: z.enum(['discussion', 'breakdown']),
  output: z.object({
    answerMd: z.string(),
    questions: z.array(z.string()),
    drafts: z.array(
      z.object({
        title: z.string(),
        descriptionMd: z.string().nullable().optional(),
        priority: prioritySchema,
        estimateHours: z.string().nullable().optional(),
        sourceIds: z.array(z.string()),
      }),
    ),
    assessment: z.array(
      z.object({
        requirement: z.string(),
        coverage: z.enum(['covered', 'partial', 'uncovered', 'uncertain']),
        taskIds: z.array(z.string()),
        sourceIds: z.array(z.string()),
        explanation: z.string(),
      }),
    ),
    citations: z
      .array(z.object({ sourceId: z.string(), headingId: z.string().optional() }))
      .optional(),
  }),
  confirmation: confirmationSchema.nullable(),
});
export const assistantDraftResponseSchema = z.object({
  draftVersion: z.number(),
  sourceState: z.enum(['current', 'changed']),
  changedReasons: z.array(z.string()),
  draftSet: z
    .object({
      schemaVersion: z.literal(1),
      sourceRequestId: z.string(),
      sourceMessageId: z.string(),
      sourceVersion: z.number(),
      sourceSnapshot: z.object({
        contextHash: z.string(),
        selectedPrds: z.array(z.object({ resourceId: z.string(), contentRevision: z.number() })),
      }),
      state: z.enum(['pending', 'confirmed']),
      drafts: z.array(editableDraft.extend({ sourceIds: z.array(z.string()) })),
      selectedDraftIds: z.array(z.string()),
      confirmation: confirmationSchema.nullable(),
    })
    .nullable(),
});
export const assistantConfirmResponseSchema = z.object({
  draftVersion: z.number(),
  confirmation: confirmationSchema,
});
export type AssistantDraftResponse = z.infer<typeof assistantDraftResponseSchema>;
