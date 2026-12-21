import { Prisma } from '@prisma/client';
import type { SearchQuery } from './dto/workbench-search.dto.js';
export type SearchPosition = { at: Date; id: string; type: 'task' | 'requirement' | 'comment' };

/** One matching scan, one read view, exact total even when the requested page is empty. */
export function literalSearchQuery(
  userId: string,
  tenantId: string,
  input: SearchQuery,
  cursor: SearchPosition | null,
  includeTotal = true,
): Prisma.Sql {
  const like = '%' + input.q.replace(/[=%_]/g, '=$&') + '%';
  const branches: Prisma.Sql[] = [];
  if (!input.type || input.type === 'task')
    branches.push(
      Prisma.sql`SELECT t.id,'task' AS type,t.project_id AS projectId,t.updated_at AS updatedAt FROM tasks t INNER JOIN search_projects p ON p.projectId=t.project_id WHERE t.tenant_id=${tenantId} AND(t.title LIKE ${like} ESCAPE '=' OR t.description_md LIKE ${like} ESCAPE '=')`,
    );
  if (!input.type || input.type === 'requirement')
    branches.push(
      Prisma.sql`SELECT r.id,'requirement' AS type,r.project_id AS projectId,r.updated_at AS updatedAt FROM requirements r INNER JOIN search_projects p ON p.projectId=r.project_id WHERE r.tenant_id=${tenantId} AND(r.title LIKE ${like} ESCAPE '=' OR r.description_md LIKE ${like} ESCAPE '=')`,
    );
  if (!input.type || input.type === 'comment')
    branches.push(
      Prisma.sql`SELECT c.id,'comment' AS type,c.project_id AS projectId,c.updated_at AS updatedAt FROM comments c INNER JOIN search_projects p ON p.projectId=c.project_id LEFT JOIN tasks t ON c.document_type='task' AND t.id=c.document_id AND t.tenant_id=${tenantId} AND t.project_id=c.project_id LEFT JOIN requirements r ON c.document_type='requirement' AND r.id=c.document_id AND r.tenant_id=${tenantId} AND r.project_id=c.project_id WHERE c.tenant_id=${tenantId} AND c.deleted_at IS NULL AND(t.id IS NOT NULL OR r.id IS NOT NULL) AND c.body_md LIKE ${like} ESCAPE '='`,
    );
  const projects = Prisma.sql`search_projects AS(SELECT pm.project_id AS projectId FROM project_members pm INNER JOIN projects p ON p.id=pm.project_id AND p.tenant_id=${tenantId} WHERE pm.tenant_id=${tenantId} AND pm.user_id=${userId} AND pm.status='active'),`;
  return searchPageQuery(
    tenantId,
    Prisma.join(branches, ' UNION ALL '),
    input.limit,
    cursor,
    includeTotal,
    projects,
  );
}

/** Count all authorized matches, then apply the cursor and fetch only page details. */
export function searchPageQuery(
  tenantId: string,
  matches: Prisma.Sql,
  limit: number,
  cursor: SearchPosition | null,
  includeTotal: boolean,
  projects = Prisma.empty,
) {
  const position = cursor
    ? Prisma.sql`WHERE updatedAt<${cursor.at} OR(updatedAt=${cursor.at} AND id<${cursor.id}) OR(updatedAt=${cursor.at} AND id=${cursor.id} AND type>${cursor.type})`
    : Prisma.empty;
  const totals = includeTotal
    ? Prisma.sql`search_total AS(SELECT /*+ NO_MERGE(search_matches) */ COUNT(*) AS total FROM search_matches),`
    : Prisma.empty;
  const payload = includeTotal
    ? Prisma.sql`total.total,payload.* FROM search_total total LEFT JOIN search_payload payload ON TRUE`
    : Prisma.sql`0 AS total,payload.* FROM search_payload payload`;
  return Prisma.sql`WITH ${projects}search_matches AS(${matches}),${totals}search_page AS(SELECT /*+ NO_MERGE(search_matches) */ id,type,projectId,updatedAt FROM search_matches ${position} ORDER BY updatedAt DESC,id DESC,type LIMIT ${limit + 1}),search_payload AS(
    SELECT page.id,t.code,page.type,page.projectId,p.name AS projectName,t.title,t.status,LEFT(COALESCE(t.description_md,''),600) AS excerpt,page.updatedAt,'task' AS documentType,t.id AS documentId FROM search_page page INNER JOIN tasks t ON page.type='task' AND t.id=page.id AND t.tenant_id=${tenantId} AND t.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tenantId}
    UNION ALL SELECT page.id,r.code,page.type,page.projectId,p.name,r.title,r.status,LEFT(COALESCE(r.description_md,''),600),page.updatedAt,'requirement',r.id FROM search_page page INNER JOIN requirements r ON page.type='requirement' AND r.id=page.id AND r.tenant_id=${tenantId} AND r.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tenantId}
    UNION ALL SELECT page.id,COALESCE(t.code,r.code),page.type,page.projectId,p.name,COALESCE(t.title,r.title),COALESCE(t.status,r.status),LEFT(c.body_md,600),page.updatedAt,c.document_type,c.document_id FROM search_page page INNER JOIN comments c ON page.type='comment' AND c.id=page.id AND c.tenant_id=${tenantId} AND c.project_id=page.projectId INNER JOIN projects p ON p.id=page.projectId AND p.tenant_id=${tenantId} LEFT JOIN tasks t ON c.document_type='task' AND t.id=c.document_id AND t.tenant_id=${tenantId} AND t.project_id=c.project_id LEFT JOIN requirements r ON c.document_type='requirement' AND r.id=c.document_id AND r.tenant_id=${tenantId} AND r.project_id=c.project_id
  ) SELECT /*+ MAX_EXECUTION_TIME(2000) */ ${payload} ORDER BY payload.updatedAt DESC,payload.id DESC,payload.type`;
}
