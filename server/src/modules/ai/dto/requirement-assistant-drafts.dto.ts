import { z } from 'zod';
import { taskCreate } from '../../tasks/dto/tasks.dto.js';
import { breakdownOutput } from './breakdown.dto.js';
import { breakdownSnapshot } from '../breakdown-context.service.js';

export const draftVersion = z.number().int().nonnegative().max(4294967295);
export const editableDraft = taskCreate
  .pick({ title: true, descriptionMd: true, priority: true, assigneeId: true, estimateHours: true })
  .extend({
    draftId: z.uuidv7(),
  })
  .strict();
export const savedDraft = editableDraft.extend({ sourceIds: z.array(z.string()).max(100) });
export const draftConfirmation = z.object({
  confirmedAt: z.iso.datetime(),
  createdTasks: z
    .array(z.object({ draftId: z.uuidv7(), id: z.uuid(), code: z.string() }))
    .min(1)
    .max(8),
});
export const assistantDraftSet = z.object({
  schemaVersion: z.literal(1),
  sourceRequestId: z.uuidv7(),
  sourceMessageId: z.uuidv7(),
  sourceVersion: draftVersion,
  sourceSnapshot: breakdownSnapshot,
  state: z.enum(['pending', 'confirmed']),
  drafts: z.array(savedDraft).max(8),
  selectedDraftIds: z.array(z.uuidv7()).max(8),
  confirmation: draftConfirmation.nullable(),
});
export const assistantDraftSave = z.strictObject({
  draftVersion,
  drafts: z.array(editableDraft).max(8),
  selectedDraftIds: z.array(z.uuidv7()).max(8),
});
export const assistantDraftConfirm = assistantDraftSave
  .extend({
    sourceRequestId: z.uuidv7(),
    confirmCompletedRequirement: z.boolean().optional(),
  })
  .strict();
export const assistantDraftResponse = z.object({
  draftVersion,
  draftSet: assistantDraftSet.nullable(),
  sourceState: z.enum(['current', 'changed']),
  changedReasons: z.array(z.string()),
});
export const assistantConfirmResponse = z.object({ draftVersion, confirmation: draftConfirmation });
export const assistantPayload = z.object({
  schemaVersion: z.literal(1),
  intent: z.enum(['discussion', 'breakdown']),
  output: breakdownOutput.extend({
    citations: z
      .array(z.object({ sourceId: z.string(), headingId: z.string().optional() }))
      .optional(),
  }),
  confirmation: draftConfirmation.nullable(),
});
