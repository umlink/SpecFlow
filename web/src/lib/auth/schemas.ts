import { z } from 'zod';
export const userSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  username: z.string(),
  displayName: z.string(),
  platformRole: z.string(),
});
export const tenantSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.string(),
  role: z.string(),
  membershipStatus: z.string(),
  /** Optimistic-lock token used by owner transfer. */
  version: z.number().int().nonnegative(),
});
export const authResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
  user: userSchema,
  tenants: z.array(tenantSchema),
  tenantUnavailable: z.boolean().optional(),
});
export const tokenResponseSchema = z.object({
  accessToken: z.string().min(1),
  expiresIn: z.number().int().positive(),
});
export const csrfSchema = z.object({ csrfToken: z.string().min(1) });
export const loginInputSchema = z.object({
  identifier: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(128),
});
export type SessionUser = z.infer<typeof userSchema>;
export type SessionTenant = z.infer<typeof tenantSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
