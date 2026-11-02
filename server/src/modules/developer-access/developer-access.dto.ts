import { z } from 'zod';
export const tokenCreate = z.strictObject({
  name: z.string().trim().min(1).max(100),
  /** Explicit opt-in for AI test batch creation/result writeback/unclear marks. */
  allowTestExecution: z.boolean().optional(),
});
export const tokenQuery = z.strictObject({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export const tokenView = z.strictObject({
  id: z.uuid(),
  tenantId: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  /** Owner-visible token value; null for tokens created before the value was kept. */
  token: z.string().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
  allowTestExecution: z.boolean(),
});
export const createdToken = z.strictObject({ token: z.string(), item: tokenView });
export const tokenList = z.strictObject({
  enabled: z.boolean(),
  items: z.array(tokenView),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
});
