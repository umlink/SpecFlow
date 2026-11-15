import { Navigate, useParams } from 'react-router';
import { paths } from '@/lib/paths';
import { defectDialogPath } from '@/lib/defect-navigation';

/** Old defect detail URLs (bookmarks, notifications, audit rows) open the dialog over the list. */
export function DefectDetailRedirect() {
  const { tenantId = '', projectId = '', defectId = '' } = useParams();
  return (
    <Navigate
      replace
      to={defectDialogPath(tenantId, projectId, defectId, paths.defects(tenantId, projectId))}
    />
  );
}
