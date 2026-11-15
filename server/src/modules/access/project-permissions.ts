import type { Actor } from '../identity/actor.js';

/** Consumes an already authorized scope; does not grant content access or permit archived writes. */
export function isProjectManager(
  actor: Pick<Actor, 'userId'>,
  scope: {
    member: { role: string };
    project: { leaderId: string };
    projectMember: { role: string } | null;
  },
): boolean {
  return (
    ['owner', 'admin'].includes(scope.member.role) ||
    (scope.projectMember?.role === 'leader' && scope.project.leaderId === actor.userId)
  );
}
