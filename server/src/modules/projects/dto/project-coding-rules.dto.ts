import { z } from 'zod';

const content = z.string().max(20000);
const version = z.number().int().nonnegative();

export const updateProjectCodingRules = z.strictObject({ contentMd: content, version });
export const projectCodingRulesResponse = z.strictObject({
  contentMd: content,
  version,
  updatedAt: z.iso.datetime().nullable(),
  updatedBy: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  canEdit: z.boolean(),
});
