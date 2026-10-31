import { z } from 'zod';
export const labelColor = z.enum(['neutral', 'blue', 'green', 'amber', 'red', 'purple']);
export const labelIds = z
  .array(z.uuidv7())
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate labels');
export const labelSummary = z.strictObject({ id: z.uuid(), name: z.string(), color: labelColor });
export const labelResponse = labelSummary.extend({ version: z.number().int().nonnegative() });
export const labelsResponse = z.strictObject({
  items: z.array(labelResponse).max(100),
  total: z.number().int(),
  canManage: z.boolean(),
});
export const labelCreate = z.strictObject({
  name: z.string().trim().min(1).max(32),
  color: labelColor.default('neutral'),
});
export const labelPatch = z.strictObject({
  version: z.number().int().nonnegative(),
  name: z.string().trim().min(1).max(32),
  color: labelColor,
});
export const labelDelete = z.strictObject({ version: z.coerce.number().int().nonnegative() });
