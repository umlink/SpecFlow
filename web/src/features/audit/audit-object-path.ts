import { z } from 'zod';
import { paths } from '@/lib/paths';
import type { AuditItem } from './schemas';

/** Only known internal object kinds and UUID scope metadata become links.
 * The destination retains its own current project/object access check. */
export function auditObjectPath(tenantId: string, item: AuditItem): string | null {
  if (!item.objectId || !z.uuid().safeParse(item.objectId).success) return null;
  if (item.objectType === 'project') return paths.project(tenantId, item.objectId);
  const projectId = item.objectProjectId ?? item.metadata.projectId;
  if (typeof projectId !== 'string' || !z.uuid().safeParse(projectId).success) return null;
  if (item.objectType === 'requirement')
    return paths.requirement(tenantId, projectId, item.objectId);
  if (item.objectType === 'task') return paths.task(tenantId, projectId, item.objectId);
  if (item.objectType === 'defect') return paths.defect(tenantId, projectId, item.objectId);
  if (item.objectType === 'iteration') return paths.iteration(tenantId, projectId, item.objectId);
  if (item.objectType === 'test_case')
    return paths.testCases(tenantId, projectId) + '?caseId=' + encodeURIComponent(item.objectId);
  return null;
}
