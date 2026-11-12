import { apiClient, apiError, idempotentWriteApi, readApi, expectApi } from '@/lib/api/client';
import {
  dashboardSchema,
  memberListSchema,
  memberSchema,
  projectListSchema,
  projectSchema,
  tenantMemberListSchema,
} from './schemas';
import type { TenantMember } from './schemas';
import type { OverviewFilters } from './overview-filters';
import type {
  Project,
  ProjectDashboard,
  ProjectFormValues,
  ProjectList,
  ProjectMemberList,
  ProjectSettingsFormValues,
  ProjectStatus,
} from './schemas';

const idempotencyHeaders = (key: string) => ({
  'Idempotency-Key': key,
  'idempotency-key': key,
});
export function listProjects(
  tenantId: string,
  query: { status: ProjectStatus; offset: number; limit: number },
  signal: AbortSignal,
): Promise<ProjectList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects', {
        params: { path: { tenantId }, query },
        signal,
      }),
    projectListSchema,
  );
}
export function getProject(
  tenantId: string,
  projectId: string,
  signal: AbortSignal,
): Promise<Project> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}', {
        params: { path: { tenantId, projectId } },
        signal,
      }),
    projectSchema,
  );
}
export function getProjectDashboard(
  tenantId: string,
  projectId: string,
  page: { offset: number; limit: number } & OverviewFilters,
  signal: AbortSignal,
): Promise<ProjectDashboard> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/dashboard', {
        params: {
          path: { tenantId, projectId },
          query: {
            loadOffset: page.offset,
            loadLimit: page.limit,
            period: page.period,
            iteration: page.iteration,
            assignee: page.assignee,
            startDate: page.startDate,
            endDate: page.endDate,
          },
        },
        signal,
      }),
    dashboardSchema,
  );
}
export function createProject(
  tenantId: string,
  values: ProjectFormValues,
  idempotencyKey: string,
): Promise<Project> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects', {
        params: { path: { tenantId }, header: idempotencyHeaders(idempotencyKey) },
        body: {
          key: values.key,
          name: values.name,
          description: values.description.trim() ? values.description : null,
          startDate: values.startDate || null,
          endDate: values.endDate || null,
        },
      }),
    projectSchema,
  );
}
/** Management read keeps Owner/Admin without membership able to load basic info. */
export function getProjectManagement(
  tenantId: string,
  projectId: string,
  signal: AbortSignal,
): Promise<Project> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/management', {
        params: { path: { tenantId, projectId } },
        signal,
      }),
    projectSchema,
  );
}
export async function updateProject(
  tenantId: string,
  projectId: string,
  values: ProjectSettingsFormValues,
  version: number,
): Promise<Project> {
  const result = await apiClient.PATCH('/api/tenants/{tenantId}/projects/{projectId}', {
    params: { path: { tenantId, projectId } },
    body: {
      name: values.name,
      description: values.description.trim() ? values.description : null,
      startDate: values.startDate || null,
      endDate: values.endDate || null,
      version,
    },
  });
  return expectApi(result, projectSchema);
}
export function archiveProject(
  tenantId: string,
  projectId: string,
  version: number,
  idempotencyKey: string,
): Promise<Project> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/archive', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: { version },
      }),
    projectSchema,
  );
}
export function restoreProject(
  tenantId: string,
  projectId: string,
  version: number,
  idempotencyKey: string,
): Promise<Project> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/restore', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: { version },
      }),
    projectSchema,
  );
}
/** Tenant member directory (Owner/Admin only); pages through the active roster. */
export async function listTenantMemberDirectory(
  tenantId: string,
  signal: AbortSignal,
): Promise<TenantMember[]> {
  const limit = 100;
  const collected: TenantMember[] = [];
  for (let offset = 0; ; offset += limit) {
    const page = await readApi(
      () =>
        apiClient.GET('/api/tenants/{tenantId}/members', {
          params: { path: { tenantId }, query: { offset, limit, status: 'active' } },
          signal,
        }),
      tenantMemberListSchema,
    );
    collected.push(...page.items);
    if (collected.length >= page.total || page.items.length === 0) return collected;
  }
}
export function listProjectMembers(
  tenantId: string,
  projectId: string,
  query: { q: string; offset: number; limit: number },
  signal: AbortSignal,
): Promise<ProjectMemberList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/members', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    memberListSchema,
  );
}
export function listProjectMemberCandidates(
  tenantId: string,
  projectId: string,
  query: { q: string; offset: number; limit: number },
  signal: AbortSignal,
): Promise<ProjectMemberList> {
  return readApi(
    () =>
      apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/member-candidates', {
        params: { path: { tenantId, projectId }, query },
        signal,
      }),
    memberListSchema,
  );
}
export function addProjectMember(
  tenantId: string,
  projectId: string,
  userId: string,
  idempotencyKey: string,
): Promise<ProjectMemberList['items'][number]> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/members', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: { userId },
      }),
    memberSchema,
  );
}
export function transferProjectLeader(
  tenantId: string,
  projectId: string,
  targetUserId: string,
  version: number,
  idempotencyKey: string,
): Promise<Project> {
  return idempotentWriteApi(
    () =>
      apiClient.POST('/api/tenants/{tenantId}/projects/{projectId}/leader-transfer', {
        params: { path: { tenantId, projectId }, header: idempotencyHeaders(idempotencyKey) },
        body: { targetUserId, version },
      }),
    projectSchema,
  );
}
/** The server answers 204 without a body, so this write skips response parsing. */
export async function removeProjectMember(
  tenantId: string,
  projectId: string,
  userId: string,
  confirmUnassign: boolean,
  idempotencyKey: string,
): Promise<void> {
  const result = await apiClient.DELETE(
    '/api/tenants/{tenantId}/projects/{projectId}/members/{userId}',
    {
      params: {
        path: { tenantId, projectId, userId },
        query: { confirmUnassign: confirmUnassign ? ('true' as const) : ('false' as const) },
        header: idempotencyHeaders(idempotencyKey),
      },
    },
  );
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}

export async function listProjectMemberAddCandidates(
  tenantId: string,
  projectId: string,
  signal: AbortSignal,
) {
  const items: import('./schemas').ProjectMember[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = await readApi(
      () =>
        apiClient.GET('/api/tenants/{tenantId}/projects/{projectId}/member-add-candidates', {
          params: { path: { tenantId, projectId }, query: { offset, limit: 100 } },
          signal,
        }),
      memberListSchema,
    );
    items.push(...page.items);
    if (items.length >= page.total || !page.items.length) return items;
  }
}
