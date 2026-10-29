import { useParams } from 'react-router';
import { useSession } from '@/lib/auth/session';
import { WorkbenchPage } from '@/features/workbench/workbench-page';

export function WorkbenchRoutePage() {
  const { tenantId = '' } = useParams();
  const session = useSession();
  return (
    <WorkbenchPage
      key={tenantId}
      tenantId={tenantId}
      userName={session.user?.displayName ?? '你'}
    />
  );
}
