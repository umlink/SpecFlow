import { documentFieldsSchema, documentResponseSchema } from '../../common/rich-text/rich-text.js';
import { z } from 'zod';

export const guideVariables = [
  'platformUrl',
  'skillDownloadUrl',
  'skillScriptDownloadUrl',
  'tenantId',
  'token',
  'mcpUrl',
] as const;
export const guideBody = z.strictObject({
  documents: documentFieldsSchema(['markdown']),
  type: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(100),
  markdown: z
    .string()
    .min(1)
    .max(64000)
    .refine((text) => text.trim().length > 0, 'Markdown is required.')
    .refine((text) => Buffer.byteLength(text, 'utf8') <= 131072, 'Markdown exceeds 128 KiB.')
    .refine(
      (text) =>
        [...text.matchAll(/\{\{([^{}]*)\}\}/g)].every((match) =>
          guideVariables.some((key) => key === match[1]?.trim()),
        ),
      'Unknown template variable.',
    ),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(100000),
});
export const guideQuery = z.strictObject({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const guideSummary = z.strictObject({
  id: z.uuid(),
  type: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: z.iso.datetime(),
});
export const guideDetail = guideSummary.extend({
  markdown: z.string(),
  documents: documentResponseSchema,
});
export const guideList = z.strictObject({
  items: z.array(guideSummary),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});
