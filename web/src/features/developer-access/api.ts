import { z } from 'zod';
import { apiClient, apiError, expectApi, readApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
export const tokenSchema = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  token: z.string().nullable(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
  allowTestExecution: z.boolean(),
});
export const tokenListSchema = z.object({
  enabled: z.boolean(),
  items: z.array(tokenSchema),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
}) satisfies z.ZodType<
  operations['listDeveloperTokens']['responses'][200]['content']['application/json']['data']
>;
const createdSchema = z.object({ token: z.string(), item: tokenSchema });
export const tokenNameSchema = z.object({
  name: z.string().trim().min(1, '请输入令牌名称').max(100, '最多100个字符'),
  allowTestExecution: z.boolean(),
});
export const developerTokensKey = (tenantId: string) =>
  ['tenant', tenantId, 'developer-tokens'] as const;
export function listDeveloperTokens(tenantId: string, offset: number, signal: AbortSignal) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/developer-tokens', {
        params: { path: { tenantId }, query: { offset, limit: 20 } },
        signal,
      }),
    tokenListSchema,
  );
}
export async function createDeveloperToken(
  tenantId: string,
  name: string,
  allowTestExecution: boolean,
) {
  return expectApi(
    await apiClient.POST('/api/tenants/{tenantId}/developer-tokens', {
      params: { path: { tenantId } },
      body: { name, allowTestExecution },
    }),
    createdSchema,
  );
}
export async function revokeDeveloperToken(tenantId: string, id: string) {
  const r = await apiClient.DELETE('/api/tenants/{tenantId}/developer-tokens/{id}', {
    params: { path: { tenantId, id } },
  });
  if (!r.response.ok) throw apiError(r.response.status, r.error);
}
