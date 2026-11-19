import { MarkdownEditor } from '@/components/business/markdown-editor';
import { useQuery } from '@tanstack/react-query';
import { projectQuery } from '@/features/projects';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { useSession } from '@/lib/auth/session';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { createComment, deleteComment } from './api';
import { documentCommentsQuery, documentKeys } from './queries';
import type { DocumentType } from './schemas';

function failureMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === serverErrorCodes.FORBIDDEN)
      return '只有作者本人或项目管理员可以删除这条评论。';
    return error.message || fallback;
  }
  return fallback;
}
export function DocumentCommentsCard({
  tenantId,
  projectId,
  documentType,
  documentId,
  onDirtyChange,
  onSavingChange,
  readOnly = false,
  hideHints = false,
}: {
  tenantId: string;
  projectId: string;
  documentType: DocumentType;
  documentId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  readOnly?: boolean;
  /** Tabs already label the panel; drop the secondary guidance text. */
  hideHints?: boolean;
}) {
  const session = useSession();
  const project = useQuery(projectQuery(tenantId, projectId));
  const canModerate = project.isSuccess && project.data.canManage === true;
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; version: number } | null>(null);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  useEffect(() => {
    onDirtyChange?.(Boolean(draft));
  }, [draft, onDirtyChange]);
  const [error, setError] = useState<string | null>(null);
  const idempotency = useRef<string | null>(null);
  const query = useInfiniteQuery(
    documentCommentsQuery(tenantId, projectId, documentType, documentId),
  );
  const create = useMutation({
    mutationFn: (bodyMd: string) => {
      const key = (idempotency.current ??= crypto.randomUUID());
      return createComment(tenantId, projectId, documentType, documentId, bodyMd, key);
    },
  });
  useEffect(() => {
    onSavingChange?.(create.isPending);
  }, [create.isPending, onSavingChange]);
  const remove = useMutation({
    mutationFn: (comment: { id: string; version: number }) =>
      deleteComment(tenantId, projectId, comment.id, comment.version, crypto.randomUUID()),
  });
  async function submit(): Promise<void> {
    const bodyMd = draft.trim();
    if (readOnly || !bodyMd || create.isPending) return;
    setError(null);
    try {
      await create.mutateAsync(bodyMd);
      idempotency.current = null;
      setDraft('');
      await queryClient.invalidateQueries({
        queryKey: documentKeys.comments(tenantId, projectId, documentType, documentId),
      });
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.current = null;
      setError(failureMessage(cause, '评论未发布，请重试。'));
    }
  }
  async function onDelete(comment: { id: string; version: number }): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync(comment);
      setDeleteTarget(null);
      await queryClient.invalidateQueries({
        queryKey: documentKeys.comments(tenantId, projectId, documentType, documentId),
      });
    } catch (cause) {
      setError(failureMessage(cause, '删除评论未完成，请重试。'));
    }
  }
  const comments = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Card variant="section" className={comments.length ? undefined : 'border-b-0'}>
      <CardHeader>
        <CardTitle>评论</CardTitle>
        {!hideHints && <CardDescription>支持 Markdown；按时间从新到旧排列。</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <MarkdownEditor
            showToolbar={false}
            disabled={readOnly || create.isPending}
            value={draft}
            onChange={(next) => setDraft(next)}
            height={100}
            maxHeight={300}
            placeholder="写下评论，支持 Markdown（@ 提醒将在后续版本开放）"
            ariaLabel="评论内容"
          />
          <div
            className={
              hideHints
                ? 'flex items-center justify-end gap-3'
                : 'flex items-center justify-between gap-3'
            }
          >
            {!hideHints && (
              <span className="text-xs text-muted-foreground">
                仅项目成员可见；发布后本人可删除。
              </span>
            )}
            <Button
              type="button"
              size="sm"
              disabled={readOnly || !draft.trim() || create.isPending}
              onClick={() => void submit()}
            >
              {create.isPending && <Spinner data-icon="inline-start" />}
              发布评论
            </Button>
          </div>
        </div>
        {error && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {query.isError && (
          <Alert variant="destructive">
            <AlertTitle>评论加载失败</AlertTitle>
            <AlertDescription>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())
                }
              >
                重新加载评论
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {query.isPending ? (
          <p role="status" aria-label="正在加载评论" className="py-2 text-sm text-muted-foreground">
            正在加载评论…
          </p>
        ) : comments.length ? (
          <ul className="flex list-none flex-col divide-y divide-border p-0">
            {comments.map((comment) => (
              <li key={comment.id} className="group/comment flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium">{comment.author.displayName}</span>
                  <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
                    {new Intl.DateTimeFormat('zh-CN', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(comment.createdAt))}
                  </time>
                  {(comment.author.id === session.user?.id || canModerate) && (
                    <span className="pointer-events-none ml-auto opacity-0 transition-opacity group-hover/comment:pointer-events-auto group-hover/comment:opacity-100 group-focus-within/comment:pointer-events-auto group-focus-within/comment:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        aria-label={`删除 ${comment.author.displayName} 的评论`}
                        disabled={readOnly || remove.isPending}
                        onClick={() => {
                          setError(null);
                          setDeleteTarget({ id: comment.id, version: comment.version });
                        }}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    </span>
                  )}
                </div>
                {comment.bodyMd.trim() ? (
                  <MarkdownPreview source={comment.bodyMd} />
                ) : (
                  <Badge variant="secondary">仅附件</Badge>
                )}
              </li>
            ))}
          </ul>
        ) : null}
        {query.hasNextPage && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-fit"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            加载更早的评论
          </Button>
        )}
        <Dialog
          open={deleteTarget !== null}
          onOpenChange={(open) => {
            if (!open && !remove.isPending) setDeleteTarget(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>删除这条评论？</DialogTitle>
              <DialogDescription>删除后不能恢复，相关通知将不再展示评论内容。</DialogDescription>
            </DialogHeader>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                variant="secondary"
                disabled={remove.isPending}
                onClick={() => setDeleteTarget(null)}
              >
                返回
              </Button>
              <Button
                variant="destructive"
                disabled={readOnly || remove.isPending}
                onClick={() => {
                  if (deleteTarget) void onDelete(deleteTarget);
                }}
              >
                确认删除评论
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
