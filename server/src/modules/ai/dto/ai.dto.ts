import { aiRequestStatus } from '../ai-request-status.js';
import { z } from 'zod';
import { features } from '../templates.js';

export const featureSchema = z.enum(features);
export const aiUsageFeatureSchema = z.enum([...features, 'connection_test']);
export const versionSchema = z.number().int().min(0).max(4294967295);
export const settingsPatchSchema = z.strictObject({
  version: versionSchema,
  aiEnabled: z.boolean().optional(),
  allowTimeAggregationExternal: z.boolean().optional(),
  aiMonthlyQuota: z.number().int().min(0).max(4294967295).optional(),
  confirmAffected: z.boolean().optional(),
});
export const settingsResponseSchema = z.object({
  aiEnabled: z.boolean(),
  allowTimeAggregationExternal: z.boolean(),
  aiMonthlyQuota: z.number().int(),
  version: versionSchema,
});
export const baseUrlSchema = z
  .string()
  .url()
  .max(500)
  .refine((value) => {
    const url = new URL(value);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, 'HTTP(S) URL without credentials, query or fragment required.');
const keySchema = z
  .string()
  .max(8192)
  .refine((value) => !/[\r\n]/.test(value));
const providerFields = {
  name: z.string().trim().min(1).max(120),
  baseUrl: baseUrlSchema,
  apiKey: keySchema,
  timeoutSeconds: z.number().int().min(1).max(60).default(60),
  enabled: z.boolean().default(true),
};
export const providerCreateSchema = z.strictObject(providerFields);
export const providerPatchSchema = z.strictObject({
  version: versionSchema,
  name: providerFields.name.optional(),
  baseUrl: baseUrlSchema.optional(),
  apiKey: keySchema.optional(),
  timeoutSeconds: z.number().int().min(1).max(60).optional(),
  enabled: z.boolean().optional(),
  confirmAffected: z.boolean().optional(),
});
export const providerResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  baseUrl: z.string(),
  hasApiKey: z.boolean(),
  enabled: z.boolean(),
  timeoutSeconds: z.number().int(),
  version: versionSchema,
  insecureConnection: z.boolean(),
  affectedFeatures: z.array(featureSchema),
});
export const providerListSchema = z.object({
  items: z.array(providerResponseSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export const providerListQuerySchema = z.strictObject({
  offset: z.coerce.number().int().min(0).max(10000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export const deleteQuerySchema = z.strictObject({
  version: z.coerce.number().int().min(0).max(4294967295),
});
export const featurePatchSchema = z.strictObject({
  version: versionSchema,
  enabled: z.boolean().optional(),
  providerId: z.string().uuid().nullable().optional(),
  model: z.string().trim().min(1).max(120).nullable().optional(),
  temperature: z.number().min(0).max(2).multipleOf(0.01).nullable().optional(),
  contextTokens: z.number().int().min(1).max(10000000).optional(),
  maxOutputTokens: z.number().int().min(1).max(1000000).optional(),
  promptTemplate: z.string().trim().min(1).max(20000).nullable().optional(),
  confirmAffected: z.boolean().optional(),
});
export const featureResponseSchema = z.object({
  feature: featureSchema,
  enabled: z.boolean(),
  providerId: z.string().uuid().nullable(),
  model: z.string().nullable(),
  temperature: z.number().nullable(),
  contextTokens: z.number().int().nullable(),
  maxOutputTokens: z.number().int(),
  promptTemplate: z.string().nullable(),
  version: versionSchema,
  isCustom: z.boolean(),
});
export const templateResponseSchema = z.object({
  feature: featureSchema,
  builtInTemplate: z.string(),
  effectiveTemplate: z.string(),
  variables: z.array(z.string()),
  readOnlyConstraints: z.string(),
  isCustom: z.boolean(),
});
export const previewSchema = z.strictObject({ promptTemplate: z.string().min(1).max(20000) });
export const previewResponseSchema = z.object({
  preview: z.string(),
  usesVirtualData: z.literal(true),
  callsProvider: z.literal(false),
});
export const usageQuerySchema = z.strictObject({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  feature: aiUsageFeatureSchema.optional(),
});
export const usageRowSchema = z.object({
  feature: aiUsageFeatureSchema,
  callCount: z.number().int(),
  attemptCount: z.number().int(),
  successCount: z.number().int(),
  successfulCallCount: z.number().int(),
  successRate: z.number().nullable(),
  promptTokens: z.string(),
  completionTokens: z.string(),
  totalTokens: z.string(),
  estimatedTokens: z.string(),
});
export const usageResponseSchema = z.object({
  month: z.string(),
  items: z.array(usageRowSchema),
  organizationTotalTokens: z.string(),
  monthlyQuota: z.number().int(),
  remainingTokens: z.string(),
  quotaIsBillingHardLimit: z.literal(false),
});
export const availabilityResponseSchema = z.object({
  features: z.array(
    z.object({
      feature: featureSchema,
      available: z.boolean(),
      reason: z.string().nullable(),
      timeBasedAdviceAvailable: z.boolean().optional(),
    }),
  ),
});
export const connectionTestSchema = z
  .strictObject({
    candidateBaseUrl: baseUrlSchema.optional(),
    candidateApiKey: keySchema.optional(),
    providerId: z.string().uuid().optional(),
    version: versionSchema.optional(),
    model: z.string().trim().min(1).max(120),
    timeoutSeconds: z.number().int().min(1).max(60).default(60),
  })
  .superRefine((value, context) => {
    if (
      value.providerId
        ? value.candidateBaseUrl !== undefined ||
          value.candidateApiKey !== undefined ||
          value.version === undefined
        : !value.candidateBaseUrl || value.version !== undefined
    )
      context.addIssue({
        code: 'custom',
        message: 'Choose candidate URL/key or provider ID/version.',
      });
  });
export const connectionTestResponseSchema = z.object({
  requestId: z.string().uuid(),
  status: aiRequestStatus,
  latencyMs: z.number().int().nullable(),
  errorCode: z.string().nullable(),
});
