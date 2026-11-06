import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { retryReadFailure } from '@/lib/api/client';
import { listAttachments, listComments } from './api';
import type { AttachmentDocumentType, DocumentType } from './schemas';

export const documentScope = (
  tenantId: string,
  projectId: string,
  documentType: DocumentType | AttachmentDocumentType,
  documentId: string,
) => ['tenant', tenantId, 'project', projectId, documentType, documentId] as const;
export const documentKeys = {
  comments: (tenantId: string, projectId: string, documentType: DocumentType, documentId: string) =>
    [...documentScope(tenantId, projectId, documentType, documentId), 'comments'] as const,
  attachments: (
    tenantId: string,
    projectId: string,
    documentType: AttachmentDocumentType,
    documentId: string,
  ) => [...documentScope(tenantId, projectId, documentType, documentId), 'attachments'] as const,
};
export const documentCommentsQuery = (
  tenantId: string,
  projectId: string,
  documentType: DocumentType,
  documentId: string,
) =>
  infiniteQueryOptions({
    queryKey: documentKeys.comments(tenantId, projectId, documentType, documentId),
    queryFn: ({ signal, pageParam }) =>
      listComments(tenantId, projectId, documentType, documentId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo.nextCursor,
    staleTime: 15000,
    retry: retryReadFailure,
  });
export const documentAttachmentsQuery = (
  tenantId: string,
  projectId: string,
  documentType: AttachmentDocumentType,
  documentId: string,
) =>
  queryOptions({
    select: (data: Awaited<ReturnType<typeof listAttachments>>) => ({
      ...data,
      items: data.items.filter((item) => item.referenceType === 'mount'),
    }),
    queryKey: documentKeys.attachments(tenantId, projectId, documentType, documentId),
    queryFn: ({ signal }) => listAttachments(tenantId, projectId, documentType, documentId, signal),
    staleTime: 15000,
    retry: retryReadFailure,
  });
