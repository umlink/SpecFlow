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
const version = z.number().int().nonnegative();
export const resourceNodeSchema = z.object({
  prototypeBundle: z
    .object({ entries: z.array(z.string()), defaultEntry: z.string().nullable() })
    .nullable()
    .optional(),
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
  updatedBy: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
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
  node: resourceNodeSchema.pick({ id: true, version: true, contentRevision: true }),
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
