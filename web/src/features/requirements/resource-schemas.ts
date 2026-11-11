import { payloadSchema } from './requirement-assistant-schemas';
import { z } from 'zod';
import type { operations } from '@/lib/api/schema';

export type ResourceScope = { tenantId: string; projectId: string; requirementId: string };
export type ResourceCategory = 'prd' | 'prototype';
export type ResourceNode =
  operations['listRequirementResources']['responses'][200]['content']['application/json']['data']['items'][number];
export type ResourceCreate =
  operations['createRequirementResource']['requestBody']['content']['application/json'];
export type ResourcePatch =
  operations['updateRequirementResource']['requestBody']['content']['application/json'];
export type ResourceReplace =
  operations['replaceRequirementResource']['requestBody']['content']['application/json'];
export type AnalysisInput =
  operations['sendRequirementAnalysisMessage']['requestBody']['content']['application/json'];
export type AnalysisConversation =
  operations['createRequirementAnalysisConversation']['responses'][200]['content']['application/json']['data'];
export type AnalysisMessage =
  operations['listRequirementAnalysisMessages']['responses'][200]['content']['application/json']['data']['items'][number];
const version = z.number().int().nonnegative();
export const resourceNodeSchema = z.object({
  id: z.uuid(),
  category: z.enum(['prd', 'prototype']),
  nodeType: z.enum(['file', 'folder']),
  parentId: z.uuid().nullable(),
  name: z.string(),
  sortOrder: z.number().int(),
  attachmentId: z.uuid().nullable(),
  contentRevision: version,
  version,
  createdBy: z.uuid(),
  uploaderId: z.uuid().nullable(),
  updatedAt: z.string(),
  mimeType: z.string().nullable(),
  sizeBytes: z.number().nullable(),
}) satisfies z.ZodType<ResourceNode>;
export const resourceTreeSchema = z.object({
  treeVersion: version,
  prdVersion: version,
  items: z.array(resourceNodeSchema),
  previewAvailable: z.boolean(),
  canManage: z.boolean(),
});
export const resourceMutationSchema = z.object({
  node: resourceNodeSchema,
  treeVersion: version,
  prdVersion: version,
});
const heading = z.object({ id: z.string(), title: z.string(), level: z.number() });
export const resourceMarkdownSchema = z.object({
  resourceId: z.uuid(),
  contentRevision: version,
  sha256: z.string(),
  markdown: z.string(),
  headings: z.array(heading),
});
export const resourceTicketSchema = z.object({
  ticket: z.string(),
  expiresAt: z.string(),
  renderOrigin: z.string().url(),
});
export const analysisConversationSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  version,
  nextSequence: version,
  draftVersion: version.default(0),
  inFlightRequestId: z.uuid().nullable(),
  updatedAt: z.string(),
});
export const analysisConversationListSchema = z.object({
  items: z.array(analysisConversationSchema),
  nextCursor: z.uuid().nullable(),
});
const citation = z.object({ sourceId: z.string(), headingId: z.string().optional() });
export const analysisMessageSchema = z.object({
  id: z.uuid(),
  sequence: version,
  role: z.enum(['user', 'assistant']),
  intent: z.enum(['discussion', 'breakdown']).default('discussion'),
  payload: payloadSchema.nullable().default(null),
  contentMd: z.string(),
  aiRequestId: z.uuid().nullable(),
  status: z.enum(['pending', 'completed', 'failed', 'cancelled', 'invalid']),
  contextHash: z.string(),
  createdAt: z.string(),
  sourceManifest: z
    .object({
      historyBasisHash: z.string().optional(),
      requirementVersion: version,
      prdVersion: version,
      mode: z.enum(['all', 'selected']),
      sources: z.array(
        z.object({
          sourceId: z.string(),
          category: z.enum(['brief', 'prd', 'prototype', 'task']).optional(),
          taskId: z.string().optional(),
          resourceId: z.uuid().nullable(),
          name: z.string(),
          contentRevision: version,
          attachmentId: z.uuid().nullable(),
          sha256: z.string(),
          headings: z.array(heading),
        }),
      ),
      citations: z.array(citation),
    })
    .nullable(),
}) satisfies z.ZodType<AnalysisMessage>;
export const analysisMessagesSchema = z.object({
  conversation: analysisConversationSchema,
  items: z.array(analysisMessageSchema),
  nextCursor: z.uuid().nullable(),
});
export const analysisRequestSchema = z.object({
  intent: z.enum(['discussion', 'breakdown']),
  conversationVersion: version,
  draftVersion: version,
  requestId: z.uuid(),
  status: z.enum(['processing', 'success', 'failed', 'invalid']),
  messageId: z.uuid().nullable(),
  errorCode: z.string().nullable(),
});
export const analysisStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('started'), requestId: z.uuid() }),
  z.object({ type: z.literal('preview'), text: z.string().max(65536) }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('completed'), result: analysisRequestSchema }),
  z.object({
    type: z.literal('error'),
    status: z.number().int(),
    code: z.number().int(),
    requestId: z.uuid().nullable(),
  }),
]) satisfies z.ZodType<
  operations['streamRequirementAnalysisMessage']['responses'][200]['content']['text/event-stream']
>;
