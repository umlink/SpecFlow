import { apiClient, readApi, ApiError } from '@/lib/api/client';
import {
  myTasksSchema,
  requirementDetailSchema,
  taskDetailSchema,
  workbenchSchema,
  workbenchOverviewSchema,
  workbenchRequirementsSchema,
  workbenchDefectsSchema,
  workbenchRecentSchema,
  workbenchRecentTasksSchema,
  workbenchRecentRequirementsSchema,
} from './schemas';
import type {
  DetailTarget,
  Workbench,
  WorkbenchOverview,
  WorkbenchRequirements,
  WorkbenchDefects,
  WorkbenchRecent,
  WorkbenchRecentTasks,
  WorkbenchRecentRequirements,
  MyTaskGroup,
  MyTasks,
  WorkItemDetail,
} from './schemas';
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
export function getWorkbenchOverview(
  tenantId: string,
  signal: AbortSignal,
): Promise<WorkbenchOverview> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/overview', {
        params: { path: { tenantId } },
        signal,
      }),
    workbenchOverviewSchema,
  );
}
export function getWorkbenchRequirements(
  tenantId: string,
  signal: AbortSignal,
  offset = 0,
): Promise<WorkbenchRequirements> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/requirements', {
        params: { path: { tenantId }, query: { offset } },
        signal,
      }),
    workbenchRequirementsSchema,
  );
}
export function getWorkbenchDefects(
  tenantId: string,
  signal: AbortSignal,
  offset = 0,
): Promise<WorkbenchDefects> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/defects', {
        params: { path: { tenantId }, query: { offset } },
        signal,
      }),
    workbenchDefectsSchema,
  );
}
export function getWorkbenchRecent(
  tenantId: string,
  signal: AbortSignal,
): Promise<WorkbenchRecent> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/recent', {
        params: { path: { tenantId } },
        signal,
      }),
    workbenchRecentSchema,
  );
}
export function getWorkbenchRecentTasks(
  tenantId: string,
  signal: AbortSignal,
): Promise<WorkbenchRecentTasks> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/recent/tasks', {
        params: { path: { tenantId } },
        signal,
      }),
    workbenchRecentTasksSchema,
  );
}
export function getWorkbenchRecentRequirements(
  tenantId: string,
  signal: AbortSignal,
): Promise<WorkbenchRecentRequirements> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/workbench/recent/requirements', {
        params: { path: { tenantId } },
        signal,
      }),
    workbenchRecentRequirementsSchema,
  );
}
export function getMyTasks(
  tenantId: string,
  cursor: string | null,
  limit: number,
  group: MyTaskGroup | null,
  signal: AbortSignal,
): Promise<MyTasks> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/my-tasks', {
        params: {
          path: { tenantId },
          query: { limit, ...(cursor ? { cursor } : {}), ...(group ? { group } : {}) },
        },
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
