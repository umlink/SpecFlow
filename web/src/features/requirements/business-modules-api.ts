import { z } from 'zod';
import { queryOptions } from '@tanstack/react-query';
import { apiClient, idempotentWriteApi, readApi, writeApi } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
const moduleSchema = z.object({
  id: z.uuid(),
  requirementId: z.uuid(),
  name: z.string(),
  version: z.number(),
});
export const moduleListSchema = z.object({ items: z.array(moduleSchema), version: z.number() });
export const generatedModulesSchema = z.object({
  requestId: z.uuid(),
  version: z.number(),
  sourceVersion: z.number(),
  prdVersion: z.number(),
  names: z.array(z.string()),
});
export type BusinessModule = z.infer<typeof moduleSchema>;
export type GeneratedModules = z.infer<typeof generatedModulesSchema>;
const base =
  '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/business-modules' as const;
export const businessModulesKey = (tenantId: string, projectId: string, id: string) =>
  ['tenant', tenantId, 'project', projectId, 'business-modules', id] as const;
export const businessModulesQuery = (tenantId: string, projectId: string, id: string) =>
  queryOptions({
    queryKey: businessModulesKey(tenantId, projectId, id),
    queryFn: ({ signal }) =>
      readApi(
        () => apiClient.GET(base, { params: { path: { tenantId, projectId, id } }, signal }),
        moduleListSchema,
      ),
  });
export function addBusinessModules(
  tenantId: string,
  projectId: string,
  id: string,
  body: operations['addRequirementBusinessModules']['requestBody']['content']['application/json'],
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/business-modules/batch',
        { params: { path: { tenantId, projectId, id }, header: { 'idempotency-key': key } }, body },
      ),
    moduleListSchema,
  );
}
export function updateBusinessModule(
  tenantId: string,
  projectId: string,
  id: string,
  moduleId: string,
  body: { name: string; version: number },
) {
  return writeApi(
    () =>
      apiClient.PATCH(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/business-modules/{moduleId}',
        { params: { path: { tenantId, projectId, id, moduleId } }, body },
      ),
    moduleListSchema,
  );
}
export function deleteBusinessModule(
  tenantId: string,
  projectId: string,
  id: string,
  moduleId: string,
  version: number,
) {
  return writeApi(
    () =>
      apiClient.DELETE(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/business-modules/{moduleId}',
        { params: { path: { tenantId, projectId, id, moduleId } }, body: { version } },
      ),
    moduleListSchema,
  );
}
export function generateBusinessModules(
  tenantId: string,
  projectId: string,
  id: string,
  sourceVersion: number,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST(
        '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/business-modules/generate',
        {
          params: { path: { tenantId, projectId, id }, header: { 'idempotency-key': key } },
          body: { sourceVersion },
        },
      ),
    generatedModulesSchema,
  );
}
export function listBusinessModuleOptions(
  tenantId: string,
  projectId: string,
  query: { requirementId?: string; q?: string; cursor?: string; limit: number },
  signal: AbortSignal,
) {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/business-modules', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    z.object({
      items: z.array(moduleSchema),
      total: z.number(),
      pageInfo: z.object({ nextCursor: z.string().nullable(), hasMore: z.boolean() }),
    }),
  );
}
