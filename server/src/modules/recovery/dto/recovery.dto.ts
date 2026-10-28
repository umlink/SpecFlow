import { z } from 'zod';
import { passwordSchema, registrationSchema } from '../../identity/dto/auth.dto.js';

export const resetRequestSchema = z.strictObject({
  userIdentifier: z.string().trim().min(1).max(255),
  verifiedReason: z.string().trim().min(1).max(500),
});
export const resetLinkSchema = z.strictObject({
  resetUrl: z.url(),
  expiresAt: z.iso.datetime(),
});
export const resetCompleteSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  newPassword: passwordSchema,
});
export const platformInitSchema = registrationSchema.omit({ displayName: true }).extend({
  displayName: z.string().trim().min(1).max(100).default('Platform Administrator'),
});
export const platformRecoverSchema = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(255),
  password: passwordSchema,
  verifiedReason: z.string().trim().min(1).max(500),
});
export type ResetRequest = z.infer<typeof resetRequestSchema>;
export type ResetComplete = z.infer<typeof resetCompleteSchema>;
