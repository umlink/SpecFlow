import type { Actor } from '../identity/actor.js';

export const projectMemberRoles = {
  leader: 'leader',
  admin: 'admin',
  member: 'member',
} as const;

type ManagementScope = {
  member: { role: string };
  project: { leaderId: string };
  projectMember: { role: string } | null;
};

/** Role assignment, leadership transfer and lifecycle changes remain with these actors. */
export function canGovernProject(actor: Pick<Actor, 'userId'>, scope: ManagementScope): boolean {
  return (
    ['owner', 'admin'].includes(scope.member.role) ||
    (scope.projectMember?.role === projectMemberRoles.leader &&
      scope.project.leaderId === actor.userId)
  );
}

/** Consumes an already authorized scope; does not grant content access or permit archived writes. */
export function isProjectManager(actor: Pick<Actor, 'userId'>, scope: ManagementScope): boolean {
  return canGovernProject(actor, scope) || scope.projectMember?.role === projectMemberRoles.admin;
}

// Exporting project events requires a project role, independent of organization roles.
export function canManageWebhook(actor: Pick<Actor, 'userId'>, scope: ManagementScope): boolean {
  return (
    scope.projectMember?.role === projectMemberRoles.admin ||
    (scope.projectMember?.role === projectMemberRoles.leader &&
      scope.project.leaderId === actor.userId)
  );
}
