import { isProjectManager } from '../access/project-permissions.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Actor } from '../identity/actor.js';
import type { ProjectContext } from '../access/access.service.js';
import { BusinessError } from '../../common/errors/business-error.js';
import { projectDocumentTypeSchema } from '../../common/dto/document-types.js';
import { documentTypeSchema } from './dto/attachments.dto.js';

export type AttachmentDocument = {
  tenantId: string;
  projectId: string;
  documentType: z.infer<typeof documentTypeSchema>;
  documentId: string;
};
const rowSchema = z.object({
  version: z
    .union([z.number().int(), z.bigint()])
    .transform(Number)
    .pipe(z.number().int().nonnegative().max(4294967295)),
  authorId: z.string().optional(),
  status: z.string().optional(),
  reporterId: z.string().optional(),
  assigneeId: z.string().nullable().optional(),
});
const documentTables = {
  requirement: Prisma.sql`requirements`,
  requirement_resource: Prisma.sql`requirement_resources`,
  task: Prisma.sql`tasks`,
  defect: Prisma.sql`defects`,
  iteration: Prisma.sql`iterations`,
  comment: Prisma.sql`comments`,
};
export const documentTable = (type: AttachmentDocument['documentType']) => documentTables[type];

// Source tables are queried here without importing a business module in the reverse direction.
export async function attachmentDocument(
  tx: Prisma.TransactionClient,
  doc: AttachmentDocument,
  lock = false,
) {
  const table = documentTable(doc.documentType);
  const extra = doc.documentType === 'comment' ? Prisma.sql`AND deleted_at IS NULL` : Prisma.empty;
  const author = doc.documentType === 'comment' ? Prisma.sql`,author_id AS authorId` : Prisma.empty;
  const state =
    doc.documentType === 'iteration' || doc.documentType === 'defect'
      ? Prisma.sql`,status`
      : Prisma.empty;
  const defect =
    doc.documentType === 'defect'
      ? Prisma.sql`,reporter_id AS reporterId,assignee_id AS assigneeId`
      : Prisma.empty;
  const rows = z.array(rowSchema).parse(
    await tx.$queryRaw`
    SELECT version ${author} ${state} ${defect} FROM ${table} WHERE id=${doc.documentId}
    AND tenant_id=${doc.tenantId} AND project_id=${doc.projectId} ${extra} ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`,
  );
  const row = rows[0];
  if (!row) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
  if (doc.documentType === 'requirement_resource') {
    const resource = await tx.requirementResources.findFirst({
      where: { id: doc.documentId, tenantId: doc.tenantId, projectId: doc.projectId },
      select: { requirementId: true },
    });
    if (!resource) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    await attachmentDocument(tx, {
      ...doc,
      documentType: 'requirement',
      documentId: resource.requirementId,
    });
  }
  if (doc.documentType === 'comment') {
    const comment = await tx.comments.findFirst({
      where: {
        id: doc.documentId,
        tenantId: doc.tenantId,
        projectId: doc.projectId,
        deletedAt: null,
      },
      select: { documentType: true, documentId: true },
    });
    const parentType = projectDocumentTypeSchema.safeParse(comment?.documentType);
    if (!comment || !parentType.success) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    await attachmentDocument(tx, {
      ...doc,
      documentType: parentType.data,
      documentId: comment.documentId,
    });
  }
  return row;
}

export function requireDocumentEdit(
  actor: Actor,
  doc: AttachmentDocument,
  row: z.infer<typeof rowSchema>,
  scope: ProjectContext,
) {
  const manager = isProjectManager(actor, scope);
  if (doc.documentType === 'iteration' && !manager)
    throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  if (doc.documentType === 'iteration' && row.status === 'published')
    throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
  if (doc.documentType === 'comment' && row.authorId !== actor.userId)
    throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  if (
    doc.documentType === 'defect' &&
    !(manager || scope.project.leaderId === actor.userId) &&
    row.reporterId !== actor.userId &&
    row.assigneeId !== actor.userId
  )
    throw new BusinessError(403, commonErrorCodes.FORBIDDEN);
  if (doc.documentType === 'defect' && row.status === 'closed')
    throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT);
}

export async function hasLiveReferences(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  attachmentIds: readonly string[],
) {
  if (!attachmentIds.length) return new Set<string>();
  const rows = z.array(z.object({ id: z.string() })).parse(
    await tx.$queryRaw`
    SELECT /*+ MAX_EXECUTION_TIME(1500) */ a.id FROM attachments a FORCE INDEX(PRIMARY)
    WHERE a.tenant_id=${tenantId} AND a.project_id=${projectId} AND a.id IN (${Prisma.join(attachmentIds)})
    AND EXISTS(SELECT 1 FROM attachment_references r
    WHERE r.attachment_id=a.id AND r.tenant_id=${tenantId} AND r.project_id=${projectId}
    AND (
      (r.document_type='requirement_resource' AND EXISTS(SELECT 1 FROM requirement_resources d JOIN requirements p ON p.id=d.requirement_id AND p.tenant_id=d.tenant_id AND p.project_id=d.project_id WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id AND d.attachment_id=a.id)) OR
      (r.document_type='requirement_source_snapshot' AND EXISTS(SELECT 1 FROM requirement_source_snapshots s JOIN requirements p ON p.id=s.requirement_id AND p.tenant_id=s.tenant_id AND p.project_id=s.project_id WHERE s.id=r.document_id AND s.tenant_id=r.tenant_id AND s.project_id=r.project_id)) OR
      (r.document_type='requirement' AND EXISTS(SELECT 1 FROM requirements d WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id)) OR
      (r.document_type='task' AND EXISTS(SELECT 1 FROM tasks d WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id)) OR
      (r.document_type='defect' AND EXISTS(SELECT 1 FROM defects d WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id)) OR
      (r.document_type='iteration' AND EXISTS(SELECT 1 FROM iterations d WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id)) OR
      (r.document_type='comment' AND EXISTS(SELECT 1 FROM comments d WHERE d.id=r.document_id AND d.tenant_id=r.tenant_id AND d.project_id=r.project_id AND d.deleted_at IS NULL AND (
        (d.document_type='requirement' AND EXISTS(SELECT 1 FROM requirements p WHERE p.id=d.document_id AND p.tenant_id=d.tenant_id AND p.project_id=d.project_id)) OR
        (d.document_type='task' AND EXISTS(SELECT 1 FROM tasks p WHERE p.id=d.document_id AND p.tenant_id=d.tenant_id AND p.project_id=d.project_id)) OR
        (d.document_type='defect' AND EXISTS(SELECT 1 FROM defects p WHERE p.id=d.document_id AND p.tenant_id=d.tenant_id AND p.project_id=d.project_id))
      )))
    )) FOR SHARE`,
  );
  return new Set(rows.map((row) => row.id));
}

export async function hasLiveReference(
  tx: Prisma.TransactionClient,
  tenantId: string,
  projectId: string,
  attachmentId: string,
) {
  return (await hasLiveReferences(tx, tenantId, projectId, [attachmentId])).size > 0;
}
