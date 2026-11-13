import { z } from 'zod';
import { queryOptions } from '@tanstack/react-query';
import { apiClient, readApi, retryReadFailure } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';

const aiFeatureSchema = z.enum([
  'breakdown',
  'weekly_report',
  'risk_advice',
  'requirement_analysis',
  'test_case_generation',
  'test_case_impact_analysis',
  'test_case_increment_generation',
]);
export const aiAvailabilitySchema = z.object({
  features: z.array(
    z.object({
      feature: aiFeatureSchema,
      available: z.boolean(),
      reason: z.string().nullable(),
      timeBasedAdviceAvailable: z.boolean().optional(),
    }),
  ),
}) satisfies z.ZodType<
  operations['getAiAvailability']['responses'][200]['content']['application/json']['data']
>;
export type AiAvailability = z.infer<typeof aiAvailabilitySchema>;
export type AiFeature = z.infer<typeof aiFeatureSchema>;
/** Business gates an AI entry exposes before the user submits a request. */
export function featureAvailability(
  data: AiAvailability | undefined,
  feature: AiFeature,
): { available: boolean; reason: string | null } {
  const entry = data?.features.find((item) => item.feature === feature);
  return { available: entry?.available ?? false, reason: entry?.reason ?? null };
}
export function getAiAvailability(tenantId: string, signal: AbortSignal): Promise<AiAvailability> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/ai/availability', {
        params: { path: { tenantId } },
        signal,
      }),
    aiAvailabilitySchema,
  );
}
export const aiAvailabilityQuery = (tenantId: string) =>
  queryOptions({
    queryKey: ['tenant', tenantId, 'ai', 'availability'] as const,
    queryFn: ({ signal }) => getAiAvailability(tenantId, signal),
    staleTime: 30000,
    retry: retryReadFailure,
  });
