/** Cross-feature exports for the projects domain; keep this list minimal. */
export {
  projectCandidatesQuery,
  projectMembersQuery,
  projectQuery,
  projectsQuery,
} from './queries';
export { listProjectMemberCandidates } from './api';
export { taskStatusLabels, requirementStatusLabels, priorityLabels } from './format';
export type { ProjectMember, ProjectMemberList } from './schemas';
export type { ProjectDashboard, ProjectOverview } from './schemas';
export { OverviewDashboard, OverviewLoading } from './project-overview-dashboard';

export { useProjectAccess } from './use-project-access';
export { ProjectMemberSearchSelect } from './project-member-search-select';
