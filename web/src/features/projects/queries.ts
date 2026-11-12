import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { ApiError, retryReadFailure } from '@/lib/api/client';
import {
  listProjectMemberAddCandidates,
  getProject,
  getProjectDashboard,
  getProjectOverview,
  getProjectOverviewWorkload,
  getProjectOverviewDelays,
  getProjectOverviewTasks,
  type OverviewPage,
  getProjectManagement,
  listProjectMemberCandidates,
  listProjectMembers,
  listProjects,
  listTenantMemberDirectory,
} from './api';
import type { ProjectStatus } from './schemas';
import type { OverviewFilters } from './overview-filters';
export const projectsScope = (tenantId: string) => ['tenant', tenantId, 'projects'] as const;
export const projectScope = (tenantId: string, projectId: string) =>
  ['tenant', tenantId, 'project', projectId] as const;

// Overview has an explicit refresh action. Focus must not fan out stale heavy reads while paging.
const retryOverviewRead = (failureCount: number, error: unknown) =>
  retryReadFailure(failureCount, error) ||
  (failureCount < 2 && error instanceof ApiError && error.status === 429);
export const projectOverviewQuery = (
  tenantId: string,
  projectId: string,
  filters: OverviewFilters,
) =>
  queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'overview', 'summary', filters] as const,
    queryFn: ({ signal }) => getProjectOverview(tenantId, projectId, filters, signal),
    staleTime: 15000,
    refetchOnWindowFocus: false,
    retry: retryOverviewRead,
  });
export const projectOverviewWorkloadQuery = (
  tenantId: string,
  projectId: string,
  filters: OverviewFilters,
  page: OverviewPage,
) =>
  queryOptions({
    queryKey: [
      ...projectScope(tenantId, projectId),
      'overview',
      'workload',
      filters,
      page,
    ] as const,
    queryFn: ({ signal }) => getProjectOverviewWorkload(tenantId, projectId, filters, page, signal),
    placeholderData: (previous, previousQuery) =>
      JSON.stringify(previousQuery?.queryKey[6]) === JSON.stringify(filters) ? previous : undefined,
    staleTime: 15000,
    refetchOnWindowFocus: false,
    retry: retryOverviewRead,
  });
export const projectOverviewDelaysQuery = (
  tenantId: string,
  projectId: string,
  filters: OverviewFilters,
  page: OverviewPage,
) =>
  queryOptions({
    queryKey: [
      ...projectScope(tenantId, projectId),
      'overview',
      'iteration-delays',
      filters,
      page,
    ] as const,
    queryFn: ({ signal }) => getProjectOverviewDelays(tenantId, projectId, filters, page, signal),
    placeholderData: (previous, previousQuery) =>
      JSON.stringify(previousQuery?.queryKey[6]) === JSON.stringify(filters) ? previous : undefined,
    staleTime: 15000,
    refetchOnWindowFocus: false,
    retry: retryOverviewRead,
  });
export const projectOverviewTasksQuery = (
  tenantId: string,
  projectId: string,
  kind: 'blocked' | 'overdue',
  filters: OverviewFilters,
  page: OverviewPage,
) =>
  queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'overview', kind, filters, page] as const,
    queryFn: ({ signal }) =>
      getProjectOverviewTasks(tenantId, projectId, kind, filters, page, signal),
    placeholderData: (previous, previousQuery) =>
      JSON.stringify(previousQuery?.queryKey[6]) === JSON.stringify(filters) ? previous : undefined,
    staleTime: 15000,
    refetchOnWindowFocus: false,
    retry: retryOverviewRead,
  });

export const projectKeys = {
  list: (tenantId: string, status: ProjectStatus, offset: number, limit: number) =>
    [...projectsScope(tenantId), { status, offset, limit }] as const,
  picker: (tenantId: string) => [...projectsScope(tenantId), 'picker'] as const,
  detail: (tenantId: string, projectId: string) =>
    ['tenant', tenantId, 'project', projectId, 'detail'] as const,
  dashboard: (
    tenantId: string,
    projectId: string,
    offset: number,
    limit: number,
    filters: OverviewFilters = {},
  ) => ['tenant', tenantId, 'project', projectId, 'dashboard', filters, { offset, limit }] as const,
  management: (tenantId: string, projectId: string) =>
    ['tenant', tenantId, 'project', projectId, 'management'] as const,
  members: (tenantId: string, projectId: string, q: string, offset: number, limit: number) =>
    ['tenant', tenantId, 'project', projectId, 'members', { q, offset, limit }] as const,
  candidates: (tenantId: string, projectId: string, q: string) =>
    ['tenant', tenantId, 'project', projectId, 'candidates', { q }] as const,
  tenantDirectory: (tenantId: string) => ['tenant', tenantId, 'member-directory'] as const,
};
/** Management writes touch the project header, lists and members at once. */
export function invalidateProjectScope(
  queryClient: QueryClient,
  tenantId: string,
  projectId: string,
): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: projectScope(tenantId, projectId) }),
    queryClient.invalidateQueries({ queryKey: projectsScope(tenantId) }),
  ]).then(() => undefined);
}
export const projectsQuery = (
  tenantId: string,
  status: ProjectStatus,
  offset: number,
  limit: number,
) =>
  queryOptions({
    queryKey: projectKeys.list(tenantId, status, offset, limit),
    queryFn: ({ signal }) => listProjects(tenantId, { status, offset, limit }, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Only opened by the project switcher, so a plain page visit does not fetch it. */
export const projectPickerQuery = (tenantId: string, enabled: boolean) =>
  queryOptions({
    queryKey: projectKeys.picker(tenantId),
    queryFn: async ({ signal }) => {
      const first = await listProjects(
        tenantId,
        { status: 'active', offset: 0, limit: 100 },
        signal,
      );
      const items = [...first.items];
      // The list API has no search parameter. Read all permitted pages before filtering locally.
      for (let offset = first.items.length; offset < first.total;) {
        const page = await listProjects(tenantId, { status: 'active', offset, limit: 100 }, signal);
        if (!page.items.length) break;
        items.push(...page.items);
        offset += page.items.length;
      }
      return { ...first, items: [...new Map(items.map((item) => [item.id, item])).values()] };
    },
    enabled,
    staleTime: 30000,
    retry: retryReadFailure,
  });
export const projectQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: projectKeys.detail(tenantId, projectId),
    queryFn: ({ signal }) => getProject(tenantId, projectId, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const projectDashboardQuery = (
  tenantId: string,
  projectId: string,
  offset: number,
  limit: number,
  filters: OverviewFilters = {},
) =>
  queryOptions({
    queryKey: projectKeys.dashboard(tenantId, projectId, offset, limit, filters),
    queryFn: ({ signal }) =>
      getProjectDashboard(tenantId, projectId, { offset, limit, ...filters }, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Always refetched so optimistic-lock versions stay current for management writes. */
export const projectManagementQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: projectKeys.management(tenantId, projectId),
    queryFn: ({ signal }) => getProjectManagement(tenantId, projectId, signal),
    staleTime: 0,
    retry: retryReadFailure,
  });
export const projectMembersQuery = (
  tenantId: string,
  projectId: string,
  q: string,
  offset: number,
  limit: number,
) =>
  queryOptions({
    queryKey: projectKeys.members(tenantId, projectId, q, offset, limit),
    queryFn: ({ signal }) => listProjectMembers(tenantId, projectId, { q, offset, limit }, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const projectCandidatesQuery = (
  tenantId: string,
  projectId: string,
  q: string,
  enabled: boolean,
) =>
  queryOptions({
    queryKey: projectKeys.candidates(tenantId, projectId, q),
    queryFn: ({ signal }) =>
      listProjectMemberCandidates(tenantId, projectId, { q, offset: 0, limit: 100 }, signal),
    enabled,
    staleTime: 15000,
    retry: retryReadFailure,
  });
/** Owner/Admin only; powers the add-member dialog for project settings. */
export const tenantDirectoryQuery = (tenantId: string, enabled: boolean) =>
  queryOptions({
    queryKey: projectKeys.tenantDirectory(tenantId),
    queryFn: ({ signal }) => listTenantMemberDirectory(tenantId, signal),
    enabled,
    staleTime: 30000,
    retry: retryReadFailure,
  });

/** Loaded only while adding a member; organization size bounds the paginated directory. */
export const projectMemberIdsQuery = (tenantId: string, projectId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'member-ids'],
    enabled,
    staleTime: 0,
    retry: retryReadFailure,
    queryFn: async ({ signal }) => {
      const first = await listProjectMembers(
        tenantId,
        projectId,
        { q: '', offset: 0, limit: 100 },
        signal,
      );
      const remaining = await Promise.all(
        Array.from({ length: Math.max(0, Math.ceil(first.total / 100) - 1) }, (_, index) =>
          listProjectMembers(
            tenantId,
            projectId,
            { q: '', offset: (index + 1) * 100, limit: 100 },
            signal,
          ),
        ),
      );
      return [first, ...remaining].flatMap((page) =>
        page.items.filter((member) => member.status === 'active').map((member) => member.userId),
      );
    },
  });

export const projectAddCandidatesQuery = (tenantId: string, projectId: string, enabled: boolean) =>
  queryOptions({
    queryKey: [...projectScope(tenantId, projectId), 'member-add-candidates'] as const,
    queryFn: ({ signal }) => listProjectMemberAddCandidates(tenantId, projectId, signal),
    enabled,
    staleTime: 0,
    retry: retryReadFailure,
  });
