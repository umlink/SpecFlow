import type { DefectSummary } from './schemas';

type DefectAccess = {
  canWrite: boolean;
  canManage: boolean;
  userId: string | undefined;
  leaderId: string | undefined;
};

/** Mirrors the existing defect policy; the server rechecks current access on every write. */
export function canEditDefect(
  defect: Pick<DefectSummary, 'reporter' | 'assignee'>,
  access: DefectAccess,
): boolean {
  if (!access.canWrite || !access.userId) return false;
  return (
    access.canManage ||
    access.leaderId === access.userId ||
    defect.reporter.id === access.userId ||
    defect.assignee?.id === access.userId
  );
}
