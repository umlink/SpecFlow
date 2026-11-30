import { z } from 'zod';
import { attachmentSchema } from '../attachments/dto/attachments.dto.js';
import {
  resourceCategory,
  resourceCreate,
  resourceMutation,
  resourceReplace,
} from '../requirements/dto/requirement-resources.dto.js';
import {
  requirementCreate,
  requirementPatch,
  requirementResponse,
  requirementUpdateResult,
} from '../requirements/dto/requirements.dto.js';

const uuid = z.uuid().transform((value) => value.toLowerCase());
const idempotencyKey = z.string().regex(/^[\x21-\x7e]{1,64}$/);

export const createRequirementInput = z.strictObject({
  projectId: uuid,
  title: requirementCreate.shape.title,
  descriptionMd: requirementCreate.shape.descriptionMd,
  acceptanceCriteriaMd: requirementCreate.shape.acceptanceCriteriaMd,
  priority: requirementCreate.shape.priority,
  iterationId: uuid.nullable().optional(),
  idempotencyKey,
});

export const createRequirementResponse = requirementResponse;
export const updateRequirementInput = z
  .strictObject({
    projectId: uuid,
    requirementId: uuid,
    expectedVersion: requirementPatch.shape.version,
    clarification: requirementPatch.shape.clarification,
    title: requirementPatch.shape.title,
    priority: requirementPatch.shape.priority,
    descriptionMd: requirementPatch.shape.descriptionMd,
    acceptanceCriteriaMd: requirementPatch.shape.acceptanceCriteriaMd,
    idempotencyKey,
  })
  .refine(
    (input) =>
      ['title', 'priority', 'descriptionMd', 'acceptanceCriteriaMd', 'clarification'].some(
        (field) => Object.hasOwn(input, field),
      ),
    'At least one requirement field must be supplied.',
  );
export const updateRequirementResponse = requirementUpdateResult;

export const resourceUploadQuery = z.strictObject({
  projectId: uuid,
  requirementId: uuid,
  category: resourceCategory,
});

export const resourceUploadResponse = attachmentSchema;

export const createResourceInput = z.strictObject({
  projectId: uuid,
  requirementId: uuid,
  category: resourceCategory,
  name: resourceCreate.shape.name,
  attachmentId: z.uuidv7(),
  treeVersion: resourceCreate.shape.treeVersion,
  idempotencyKey,
});

export const createResourceResponse = resourceMutation;
export const replaceResourceInput = z.strictObject({
  projectId: uuid,
  requirementId: uuid,
  resourceId: uuid,
  expectedVersion: resourceReplace.shape.version,
  treeVersion: resourceReplace.shape.treeVersion,
  attachmentId: resourceReplace.shape.attachmentId,
  idempotencyKey,
});
export const replaceResourceResponse = resourceMutation;

export type CreateRequirementInput = z.infer<typeof createRequirementInput>;
export type ResourceUploadQuery = z.infer<typeof resourceUploadQuery>;
export type CreateResourceInput = z.infer<typeof createResourceInput>;
export type UpdateRequirementInput = z.infer<typeof updateRequirementInput>;
export type ReplaceResourceInput = z.infer<typeof replaceResourceInput>;
