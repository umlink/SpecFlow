import { z } from 'zod';
import { apiClient, idempotentWriteApi, readApi, retryReadFailure } from '@/lib/api/client';
import type { operations } from '@/lib/api/schema';
import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { taskStatusSchema } from './schemas';
const summary = z.object({
  status: z.enum(['missing', 'ready', 'stale']),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export const technicalPlanSchema = summary.extend({
  taskId: z.uuid(),
  taskVersion: z.number().int().nonnegative(),
  contextHash: z.string(),
  bodyMd: z.string().nullable(),
});
export const requirementPlansSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      code: z.string(),
      title: z.string(),
      status: taskStatusSchema,
      assignee: z.object({ id: z.uuid(), displayName: z.string() }).nullable(),
      plan: summary,
    }),
  ),
  total: z.number().int(),
  missing: z.number().int(),
  pageInfo: z.object({ hasMore: z.boolean(), nextCursor: z.string().nullable() }),
});
export type TechnicalPlan = z.infer<typeof technicalPlanSchema>;
export type RequirementPlanItem = z.infer<typeof requirementPlansSchema>['items'][number];
export const taskPlanKey = (tenantId: string, projectId: string, taskId: string) =>
  ['tenant', tenantId, 'project', projectId, 'task', taskId, 'technical-plan'] as const;
export const requirementPlansKey = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId, 'requirement-task-plans'] as const;
export function taskPlanQuery(tenantId: string, projectId: string, taskId: string) {
  return queryOptions({
    queryKey: taskPlanKey(tenantId, projectId, taskId),
    queryFn: ({ signal }) =>
      readApi(
        () =>
          apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/technical-plan', {
            params: { path: { tenantId, projectId, id: taskId } },
            signal,
          }),
        technicalPlanSchema,
      ),
    staleTime: 0,
    retry: retryReadFailure,
  });
}
export function requirementPlansQuery(tenantId: string, projectId: string, requirementId: string) {
  return infiniteQueryOptions({
    queryKey: [...requirementPlansKey(tenantId, projectId), requirementId],
    queryFn: ({ signal, pageParam }) =>
      readApi(
        () =>
          apiClient.GET(
            '/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}/task-plans',
            {
              params: {
                path: { tenantId, projectId, id: requirementId },
                query: { limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
              },
              signal,
            },
          ),
        requirementPlansSchema,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.pageInfo.nextCursor,
    staleTime: 15000,
    retry: retryReadFailure,
  });
}
type SaveInput = operations['saveTaskTechnicalPlan']['requestBody']['content']['application/json'];
export function saveTechnicalPlan(
  tenantId: string,
  projectId: string,
  taskId: string,
  body: SaveInput,
  key: string,
) {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}/technical-plan', {
        params: {
          path: { tenantId, projectId, id: taskId },
          header: { 'idempotency-key': key, 'Idempotency-Key': key },
        },
        body,
      }),
    technicalPlanSchema,
  );
}

export function invalidateTaskPlans(
  client: QueryClient,
  tenantId: string,
  projectId: string,
  requirementId?: string,
) {
  const taskScope = ['tenant', tenantId, 'project', projectId, 'task'];
  return Promise.all([
    client.invalidateQueries({
      queryKey: [
        ...requirementPlansKey(tenantId, projectId),
        ...(requirementId ? [requirementId] : []),
      ],
    }),
    // Unknown associations stay stale until their authoritative plan is opened again.
    client.invalidateQueries({
      queryKey: taskScope,
      predicate: (query) => query.queryKey.at(-1) === 'technical-plan',
      refetchType: 'none',
    }),
    client.invalidateQueries({
      queryKey: taskScope,
      predicate: (query) => {
        if (query.queryKey.at(-1) !== 'technical-plan') return false;
        if (!requirementId) return true;
        const task = z
          .object({ requirementId: z.string().nullable() })
          .safeParse(client.getQueryData([...taskScope, query.queryKey[5], 'detail']));
        return task.success && task.data.requirementId === requirementId;
      },
    }),
  ]);
}
