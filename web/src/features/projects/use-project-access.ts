import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/auth/session';
import { projectQuery } from './queries';

/** Display hints from a fresh project read; every write is still authorized server-side. */
export function useProjectAccess(tenantId: string, projectId: string) {
  const project = useQuery(projectQuery(tenantId, projectId));
  const session = useSession();
  return {
    canManage: project.isSuccess && project.data.canManage === true,
    canWrite: project.isSuccess && project.data.status === 'active',
    leaderId: project.isSuccess ? project.data.leader.id : undefined,
    userId: session.user?.id,
  };
}
