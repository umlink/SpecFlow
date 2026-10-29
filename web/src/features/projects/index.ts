/** Cross-feature exports for the projects domain; keep this list minimal. */
export {
  projectCandidatesQuery,
  projectMembersQuery,
  projectQuery,
  projectsQuery,
} from './queries';
export { taskStatusLabels, requirementStatusLabels, priorityLabels } from './format';
export type { ProjectMember, ProjectMemberList } from './schemas';
