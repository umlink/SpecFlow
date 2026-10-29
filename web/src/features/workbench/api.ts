import { apiClient, readApi, ApiError } from '@/lib/api/client';
import {
  myTasksSchema,
  requirementDetailSchema,
  taskDetailSchema,
  workbenchSchema,
} from './schemas';
import type { DetailTarget, Workbench, MyTasks, WorkItemDetail } from './schemas';
export function getWorkbench(tenantId: string, signal: AbortSignal): Promise<Workbench> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench', {
        params: { path: { tenantId } },
        signal,
      }),
    workbenchSchema,
  );
}
export function getMyTasks(
  tenantId: string,
  cursor: string | null,
  limit: number,
  signal: AbortSignal,
): Promise<MyTasks> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-tasks', {
        params: { path: { tenantId }, query: { limit, ...(cursor ? { cursor } : {}) } },
        signal,
      }),
    myTasksSchema,
  );
}
export async function getWorkItemDetail(
  tenantId: string,
  target: DetailTarget,
  signal: AbortSignal,
): Promise<WorkItemDetail> {
  const path = { tenantId, projectId: target.project.id, id: target.id };
  const detail =
    target.type === 'task'
      ? await readApi(
          () =>
            apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/tasks/{id}', {
              params: { path },
              signal,
            }),
          taskDetailSchema,
        )
      : await readApi(
          () =>
            apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/requirements/{id}', {
              params: { path },
              signal,
            }),
          requirementDetailSchema,
        );
  if (detail.projectId !== target.project.id || detail.id !== target.id) {
    throw new ApiError(200, 'INVALID_RESPONSE', '内容与当前访问范围不一致，请重新加载。');
  }
  return detail;
}
