import { prototypeBundleInfo, prototypePath } from '../../attachments/prototype-bundle.js';
import { z } from 'zod';

export const resourceCategory = z.enum(['prd', 'prototype']);
const version = z.number().int().nonnegative().max(4294967295);
export const resourceName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(
    (name) =>
      !/[\\/]/u.test(name.normalize('NFKC')) &&
      ![...name.normalize('NFKC')].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
      !['.', '..'].includes(name.normalize('NFKC')),
    '文件名不能包含路径分隔符或控制字符。',
  );
export const resourceQuery = z.strictObject({ category: resourceCategory });
export const resourceCreate = z
  .strictObject({
    category: resourceCategory,
    nodeType: z.enum(['folder', 'file']),
    name: resourceName,
    parentId: z.uuidv7().nullable().default(null),
    attachmentId: z.uuidv7().optional(),
    treeVersion: version,
  })
  .refine(
    (body) => (body.nodeType === 'file') === Boolean(body.attachmentId),
    '文件必须带附件，目录不能带附件。',
  );
export const resourcePatch = z.strictObject({
  version,
  treeVersion: version,
  name: resourceName.optional(),
  parentId: z.uuidv7().nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});
export const resourceReplace = z.strictObject({
  version,
  treeVersion: version,
  attachmentId: z.uuidv7(),
});
export const resourceDelete = z.strictObject({
  version: z.coerce.number().int().nonnegative(),
  treeVersion: z.coerce.number().int().nonnegative(),
});
export const resourceNode = z.object({
  prototypeBundle: prototypeBundleInfo.nullable().optional(),
  id: z.uuidv7(),
  category: resourceCategory,
  nodeType: z.enum(['folder', 'file']),
  parentId: z.uuidv7().nullable(),
  name: z.string(),
  sortOrder: z.number().int(),
  attachmentId: z.uuidv7().nullable(),
  contentRevision: version,
  version,
  createdBy: z.uuidv7(),
  uploaderId: z.uuidv7().nullable(),
  updatedBy: z.object({ id: z.uuidv7(), displayName: z.string() }).nullable(),
  updatedAt: z.iso.datetime(),
  mimeType: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
});
export const resourceTree = z.object({
  treeVersion: version,
  prdVersion: version,
  items: z.array(resourceNode),
  previewAvailable: z.boolean(),
  canManage: z.boolean(),
});
export const resourceMutation = z.object({
  node: resourceNode.pick({ id: true, version: true, contentRevision: true }),
  treeVersion: version,
  prdVersion: version,
});
export const resourceMarkdown = z.object({
  resourceId: z.uuidv7(),
  contentRevision: version,
  sha256: z.string(),
  markdown: z.string(),
  headings: z.array(z.object({ id: z.string(), title: z.string(), level: z.number().int() })),
});
export const previewInput = z.strictObject({
  contentRevision: version,
  entryPath: prototypePath.optional(),
});
export const previewTicket = z.object({
  ticket: z.string(),
  expiresAt: z.iso.datetime(),
  renderOrigin: z.string(),
});
