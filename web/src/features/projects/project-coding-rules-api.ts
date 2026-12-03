import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { apiClient, expectApi, readApi, retryReadFailure } from '@/lib/api/client';
import { projectScope } from './queries';

export const maxCodingRulesLength = 20000;
const codingRulesSchema = z.object({
  contentMd: z.string(),
  version: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime().nullable(),
  updatedBy: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
  canEdit: z.boolean(),
});
export type ProjectCodingRules = z.infer<typeof codingRulesSchema>;
export type CodingRulesDraft = Pick<ProjectCodingRules, 'contentMd' | 'version'>;

const endpoint = '/api/tenants/{tenantId}/projects/{projectId}/coding-rules';

export function projectCodingRulesQuery(tenantId: string, projectId: string) {
  return queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'coding-rules'] as const,
    queryFn: ({ signal }) =>
      readApi(
        () => apiClient.GET(endpoint, { params: { path: { tenantId, projectId } }, signal }),
        codingRulesSchema,
      ),
    retry: retryReadFailure,
  });
}

export async function saveProjectCodingRules(
  tenantId: string,
  projectId: string,
  draft: CodingRulesDraft,
) {
  const result = await apiClient.PATCH(endpoint, {
    params: { path: { tenantId, projectId } },
    body: draft,
  });
  return expectApi(result, codingRulesSchema);
}
