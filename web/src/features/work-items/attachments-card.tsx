import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Download, Paperclip, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { deleteAttachment, fetchAttachmentContent, uploadAttachment } from './api';
import { documentAttachmentsQuery, documentKeys } from './queries';
import type { AttachmentDocumentType } from './schemas';

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}
/**
 * Attachments live on requirement/task documents; mounting is delegated to the
 * owning feature through `onAttach`, which submits the full mount set with the
 * document's optimistic-lock version.
 */
export function DocumentAttachmentsCard({
  tenantId,
  projectId,
  documentType,
  documentId,
  entityLabel,
  disabled,
  onAttach,
}: {
  tenantId: string;
  projectId: string;
  documentType: AttachmentDocumentType;
  documentId: string;
  entityLabel: string;
  disabled?: boolean;
  onAttach: (mountIds: string[]) => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const query = useQuery(documentAttachmentsQuery(tenantId, projectId, documentType, documentId));
  const upload = useMutation({
    mutationFn: (file: File) => uploadAttachment(tenantId, projectId, file),
  });
  const download = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      fetchAttachmentContent(tenantId, projectId, input.id, new AbortController().signal).then(
        (blob) => ({ blob, name: input.name }),
      ),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteAttachment(tenantId, projectId, id),
  });
  async function onPick(files: FileList | null): Promise<void> {
    const file = files?.[0];
    if (!file) return;
    setError(null);
    try {
      const attachment = await upload.mutateAsync(file);
      // Mounting activates the temp upload server-side; resubmit the full mount set.
      const existing = (query.data?.items ?? [])
        .filter((item) => item.referenceType === 'mount')
        .map((item) => item.id);
      await onAttach([...existing, attachment.id]);
      await queryClient.invalidateQueries({
        queryKey: documentKeys.attachments(tenantId, projectId, documentType, documentId),
      });
    } catch (cause) {
      const message =
        cause instanceof ApiError
          ? cause.code === serverErrorCodes.FILE_TOO_LARGE
            ? '文件超过 20MB 上限。'
            : cause.code === serverErrorCodes.STORAGE_NOT_CONFIGURED
              ? '对象存储未配置，当前环境不支持上传。'
              : cause.code === serverErrorCodes.VERSION_CONFLICT
                ? `${entityLabel}已被他人更新，请刷新后重新上传。`
                : cause.message
          : '上传未完成，请重试。';
      setError(message);
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  }
  async function onDownload(input: { id: string; name: string }): Promise<void> {
    setError(null);
    try {
      const { blob, name } = await download.mutateAsync(input);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '下载未完成，请重试。');
    }
  }
  /**
   * The body only recognises `aiflow-attachment:<id>` inside an image node, so
   * copying the exact Markdown is what turns an upload into an inline image.
   */
  async function copyInlineReference(item: { id: string; originalName: string }): Promise<void> {
    try {
      await navigator.clipboard.writeText(`![${item.originalName}](aiflow-attachment:${item.id})`);
      setCopiedId(item.id);
    } catch {
      setCopiedId(null);
      setError('复制失败，请手动复制引用格式：![文件名](aiflow-attachment:附件ID)。');
    }
  }
  async function onDelete(id: string): Promise<void> {
    setError(null);
    try {
      await remove.mutateAsync(id);
      await queryClient.invalidateQueries({
        queryKey: documentKeys.attachments(tenantId, projectId, documentType, documentId),
      });
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === serverErrorCodes.ATTACHMENT_IN_USE
          ? '附件已被内容引用；请在编辑中先移除引用后再删除。'
          : cause instanceof ApiError
            ? cause.message
            : '删除附件未完成，请重试。',
      );
    }
  }
  const items = query.data?.items ?? [];
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>附件</CardTitle>
            <CardDescription>
              单个文件不超过 20MB；上传后立即挂载到本{entityLabel}
              。图片可「复制引用」后粘贴到描述中，保存即内嵌显示。
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || upload.isPending}
            onClick={() => fileInput.current?.click()}
          >
            {upload.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Paperclip data-icon="inline-start" />
            )}
            上传附件
          </Button>
          <input
            ref={fileInput}
            type="file"
            className="sr-only"
            aria-label="选择要上传的文件"
            onChange={(event) => void onPick(event.target.files)}
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && (
          <Alert variant="destructive">
            <AlertTitle>操作未完成</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {query.isPending ? (
          <p role="status" aria-label="正在加载附件" className="py-2 text-sm text-muted-foreground">
            正在加载附件…
          </p>
        ) : items.length ? (
          <ul className="flex list-none flex-col divide-y divide-border p-0">
            {items.map((item) => (
              <li
                key={item.referenceId}
                className="flex flex-wrap items-center gap-3 py-2.5 text-sm"
              >
                <span className="min-w-0 flex-1 truncate">{item.originalName}</span>
                <Badge variant={item.referenceType === 'inline' ? 'secondary' : 'outline'}>
                  {item.referenceType === 'inline' ? '描述内嵌' : '普通附件'}
                </Badge>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatSize(item.sizeBytes)}
                </span>
                <span className="flex shrink-0 gap-1">
                  {item.mimeType.startsWith('image/') && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`复制 ${item.originalName} 的正文引用`}
                      onClick={() => void copyInlineReference(item)}
                    >
                      {copiedId === item.id ? <Check /> : <Copy />}
                      {copiedId === item.id ? '已复制' : '复制引用'}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`下载 ${item.originalName}`}
                    disabled={download.isPending}
                    onClick={() => void onDownload({ id: item.id, name: item.originalName })}
                  >
                    <Download />
                    下载
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    aria-label={`删除 ${item.originalName}`}
                    disabled={remove.isPending}
                    onClick={() => void onDelete(item.id)}
                  >
                    <Trash2 />
                    删除
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-2 text-sm text-muted-foreground">还没有附件。</p>
        )}
      </CardContent>
    </Card>
  );
}
