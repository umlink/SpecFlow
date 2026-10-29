import { z } from 'zod';

export const passwordSchema = z.string().min(8).max(128);
export const normalizeIdentifier = (value: string): string => value.trim().toLowerCase();
export const registrationSchema = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(64)
    .regex(/^[^@\s]+$/u),
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(100),
});
export const loginSchema = z.strictObject({
  identifier: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(128),
});
export const refreshSchema = z.strictObject({ tenantId: z.uuid().optional() });
export const changePasswordSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});
export const emptyBodySchema = z.strictObject({});
export const userSummarySchema = z.strictObject({
  id: z.uuid(),
  email: z.string(),
  username: z.string(),
  displayName: z.string(),
  platformRole: z.string(),
});
export const tenantSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  status: z.string(),
  role: z.string(),
  membershipStatus: z.string(),
  /** Optimistic-lock token for owner transfer; survives across sessions. */
  version: z.number().int().nonnegative(),
});
export const authResponseSchema = z.strictObject({
  accessToken: z.string(),
  expiresIn: z.number().int(),
  user: userSummarySchema,
  tenants: z.array(tenantSummarySchema),
  tenantUnavailable: z.boolean().optional(),
});
export const csrfResponseSchema = z.strictObject({ csrfToken: z.string() });
export type Registration = z.infer<typeof registrationSchema>;
export type Login = z.infer<typeof loginSchema>;
