import { Navigate, useParams, useSearchParams } from 'react-router';
import { paths } from '@/lib/paths';
import { detailReturnPath } from '@/lib/detail-navigation';
import { taskDialogPath } from '@/lib/task-navigation';

export function TaskDetailRedirect() {
  const { tenantId = '', projectId = '', taskId = '' } = useParams();
  const [params] = useSearchParams();
  const source =
    detailReturnPath(params.get('returnTo'), tenantId, projectId) ??
    paths.tasks(tenantId, projectId);
  return <Navigate replace to={taskDialogPath(tenantId, projectId, taskId, source)} />;
}
